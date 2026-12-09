const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const electron = require("electron");
const { fixture, translationFixture } = require("./pdfFixture.cjs");
const { titleBarOptions, bindTitleBarTheme } = require("../electron/windowTitleBar.cjs");

if (typeof electron === "string") {
  const temp = fs.realpathSync(os.tmpdir());
  const profile = fs.mkdtempSync(path.join(temp, "mutsumi-desktop-test-"));
  const env = { ...process.env, MUTSUMI_TEST_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    const outcome = spawnSync(electron, [__filename], { env, stdio: "inherit", timeout: 120000, windowsHide: true });
    if (outcome.error) throw outcome.error;
    process.exitCode = outcome.status ?? 1;
  } finally {
    const resolved = fs.realpathSync(profile);
    if (resolved === profile && path.dirname(resolved) === temp) fs.rmSync(resolved, { recursive: true, maxRetries: 3 });
  }
  return;
}

const { app, BrowserWindow, ipcMain } = electron;
const root = path.resolve(__dirname, "..");
const profile = process.env.MUTSUMI_TEST_PROFILE;
const pdf = fixture();
const fileName = "reading-fixture.pdf";
const paperKey = `${fileName}:${pdf.length}:1`;
const savedFile = path.join(profile, "storage", "documents", `${Buffer.from(paperKey).toString("base64url")}.json`);
const saved = () => JSON.parse(fs.readFileSync(savedFile, "utf8"));

async function until(description, condition) {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const value = await condition();
    if (value) return value;
    await delay(80);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function openReader({ themedTitleBar = false } = {}) {
  const win = new BrowserWindow({
    width: 1440, height: 1000, show: false,
    ...(themedTitleBar ? titleBarOptions : {}),
    webPreferences: {
      offscreen: !themedTitleBar, backgroundThrottling: false, contextIsolation: true, sandbox: true,
      preload: path.join(root, "electron", "preload.cjs")
    }
  });
  const titleBarColors = [];
  if (themedTitleBar) {
    const updateOverlay = win.setTitleBarOverlay.bind(win);
    win.setTitleBarOverlay = (colors) => {
      updateOverlay(colors);
      titleBarColors.push(colors);
    };
    bindTitleBarTheme(win);
  }
  const evaluate = (source) => win.webContents.executeJavaScript(source);
  await win.loadFile(path.join(root, "dist", "index.html"));
  await until("file picker", () => evaluate('Boolean(document.querySelector("input[type=file]"))'));
  assert.equal(await evaluate('typeof window.pdfReadingStorage.saveDocument'), "function");
  const open = async (name = fileName, data = pdf) => {
    await evaluate(`(${(name, base64) => {
      const bytes = Uint8Array.from(atob(base64), (value) => value.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], name, { type: "application/pdf", lastModified: 1 }));
      const input = document.querySelector("input[type=file]");
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }})(${JSON.stringify(name)}, ${JSON.stringify(data.toString("base64"))})`);
    await until("PDF page", () => evaluate('Boolean(document.querySelector(".page-input:enabled"))'));
  };
  win.webContents.debugger.attach("1.3");
  return {
    open, evaluate, win, titleBarColors,
    close: () => {
      const closed = new Promise((resolve) => win.once("closed", resolve));
      win.close();
      return closed;
    }
  };
}

async function dragOnPage(reader, page, start, end, pathBetween = []) {
  const { evaluate, win } = reader;
  const pageBox = await until("rendered text", () => evaluate(`(() => {
    const page = document.querySelector('.page-layer[data-page-number="${page}"]');
    if (page?.dataset.renderEngine !== "pdfium" && !page?.querySelector(".text-layer span")) return null;
    const bounds = page.getBoundingClientRect();
    return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
  })()`));
  const height = page === 1 ? 520 : 315;
  const mouse = (type, [x, y]) => win.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
    type, x: Math.round(pageBox.x + pageBox.width * x / 560), y: Math.round(pageBox.y + pageBox.height * (height - y) / height),
    button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1
  });
  await mouse("mousePressed", start);
  for (const point of [...pathBetween, end]) await mouse("mouseMoved", point);
  await mouse("mouseReleased", end);
}

async function drag(reader, page, start, end, pathBetween = []) {
  await dragOnPage(reader, page, start, end, pathBetween);
  await until("selection actions", () => reader.evaluate('Boolean(document.querySelector(".selection-toolbar"))'));
}

function click(reader, selector, index = 0) {
  return reader.evaluate(`document.querySelectorAll(${JSON.stringify(selector)})[${index}].click()`);
}

function selectionRects(reader) {
  return reader.evaluate(`Array.from(document.querySelectorAll(".custom-text-selection"), (node) => {
    const box = node.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, height: box.height };
  })`);
}

async function verify() {
  let reader = await openReader();
  assert.deepEqual(
    await reader.evaluate('Array.from(document.querySelector(".brand-block").children, (item) => item.tagName)'),
    ["IMG", "BUTTON", "BUTTON"]
  );
  await reader.open();
  assert.equal(
    await reader.evaluate('document.querySelector(".brand-open-button:last-of-type + .brand-file-name")?.textContent'),
    fileName
  );
  await drag(reader, 1, [91, 423], [116, 423]);
  const [short] = await selectionRects(reader);
  assert.ok(short.height > 0);
  await drag(reader, 1, [91, 423], [299, 405], [[212, 420], [298, 416]]);
  const rects = await selectionRects(reader);
  assert.equal(rects.length, 2, JSON.stringify(rects));
  assert.ok(Math.abs(short.height - rects[0].height) <= 1, JSON.stringify(rects));
  assert.ok(rects[0].bottom <= rects[1].top + 1);

  await click(reader, ".selection-toolbar button", 3);
  await until("saved highlight", () => fs.existsSync(savedFile) && saved().annotations.length === 1);
  assert.match(saved().annotations[0].textRange.text, /^Alpha .*Bravo /s);
  assert.doesNotMatch(saved().annotations[0].textRange.text, /Neighbor|Side|Charlie/);
  await click(reader, ".add-note-bubble");
  const note = "A note saved by the desktop test";
  await reader.evaluate(`(${(value) => {
    const input = document.querySelector(".note-card textarea");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }})(${JSON.stringify(note)})`);

  await click(reader, ".thumbnail-item", 1);
  await drag(reader, 2, [73, 163], [108, 161]);
  await click(reader, ".selection-toolbar button", 3);
  await until("saved slide highlight", () => saved().annotations.length === 2);
  const formula = saved().annotations[0].textRange.text;
  for (const glyph of ["x", "2", "i"]) assert.ok(formula.includes(glyph), formula);
  assert.doesNotMatch(saved().annotations[0].textRange.text, /Separate/);
  await reader.evaluate('Array.from(document.querySelectorAll("button")).find(b => ["放大", "Zoom in"].includes(b.title)).click()');
  await reader.close();
  assert.equal(saved().reading.scale, 1.25);

  reader = await openReader();
  await reader.open();
  assert.equal(await reader.evaluate('document.querySelector(".page-input").value'), "2");
  assert.equal(await reader.evaluate('document.querySelectorAll(".annotation-mark").length'), 1);
  await click(reader, ".thumbnail-item");
  await until("restored note", () => reader.evaluate(`document.querySelector(".note-card textarea")?.value === ${JSON.stringify(note)}`));
  await reader.close();
  console.log("PDF selection, cross-line highlight, slide formula and reopen passed.");
}

async function verifyInk() {
  const name = "ink-fixture.pdf";
  const key = `${name}:${pdf.length}:1`;
  const recordPath = path.join(path.dirname(savedFile), `${Buffer.from(key).toString("base64url")}.json`);
  const timestamp = new Date().toISOString();
  fs.writeFileSync(recordPath, JSON.stringify({
    paperKey: key, updatedAt: timestamp, sheetNotes: [],
    annotations: [{
      id: "legacy-underline", paperKey: key, page: 1, style: "underline", kind: "area",
      color: "#8ec5ff", rect: { x: 0.12, y: 0.21, width: 0.2, height: 0.025 },
      hasNote: false, note: "", createdAt: timestamp, updatedAt: timestamp
    }]
  }));

  let reader = await openReader();
  await reader.open(name);
  assert.equal(await reader.evaluate('document.querySelectorAll(".annotation-visual.underline").length'), 1);
  const labels = await reader.evaluate('Array.from(document.querySelectorAll(".annotation-toolbar button:not(.swatch)"), b => b.title)');
  assert.deepEqual(labels, ["荧光笔", "涂鸦", "选择"]);
  await click(reader, 'button[title="涂鸦"]');
  await until("active ink tool", () => reader.evaluate('Boolean(document.querySelector(\'.page-layer[data-tool="ink"]\'))'));
  await dragOnPage(reader, 1, [145, 330], [245, 315], [[178, 293], [212, 342]]);
  const stroke = await until("saved ink stroke", () =>
    JSON.parse(fs.readFileSync(recordPath, "utf8")).annotations.find((item) => item.style === "ink"));
  assert.equal(stroke.stroke.length, 4);
  assert.ok(stroke.stroke[1].y > stroke.stroke[0].y && stroke.stroke[2].y < stroke.stroke[0].y);

  await click(reader, 'button[title="选择"]');
  const hitPoint = await reader.evaluate(`(() => {
    const path = document.querySelector(".annotation-mark.ink .ink-hit");
    const point = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM());
    return { x: point.x, y: point.y, hitsStroke: document.elementFromPoint(point.x, point.y) === path };
  })()`);
  assert.ok(hitPoint.hitsStroke);
  for (const type of ["mousePressed", "mouseReleased"]) {
    await reader.win.webContents.debugger.sendCommand("Input.dispatchMouseEvent", {
      type, x: hitPoint.x, y: hitPoint.y, button: "left", clickCount: 1
    });
  }
  await until("selectable ink stroke", () => reader.evaluate('Boolean(document.querySelector(".annotation-mark.ink.active"))'));

  await click(reader, 'button[title="旋转"]');
  await click(reader, 'button[title="放大"]');
  await reader.close();
  reader = await openReader();
  await reader.open(name);
  const start = await reader.evaluate(`(() => {
    const path = document.querySelector(".annotation-mark.ink .ink-hit");
    const page = path.closest(".page-layer").getBoundingClientRect();
    const point = path.getPointAtLength(0).matrixTransform(path.getScreenCTM());
    return { x: (point.x - page.left) / page.width, y: (point.y - page.top) / page.height };
  })()`);
  assert.ok(Math.abs(start.x - (1 - stroke.stroke[0].y)) < 0.01);
  assert.ok(Math.abs(start.y - stroke.stroke[0].x) < 0.01);
  await reader.close();
  console.log("Freehand ink follows the pointer, can be selected, and reopens in place after zoom and rotation. Legacy underlines still render.");
}

async function verifyAssistant() {
  const pending = [];
  ipcMain.removeHandler("assistant:run");
  ipcMain.removeHandler("assistant:quota");
  ipcMain.handle("assistant:run", (_event, request) => new Promise((resolve) => {
    pending.push({ request, reply: (value) => resolve({ ok: true, value }) });
  }));
  ipcMain.handle("assistant:quota", () => ({ ok: true, value: { used: 0, limit: 1, remaining: 1 } }));
  const reader = await openReader();
  const result = () => reader.evaluate('document.querySelector(".ai-result-placeholder pre")?.textContent ?? null');
  const history = () => reader.evaluate('Array.from(document.querySelectorAll(".ai-history-card"), (card) => card.innerText)');
  const start = async (word, y, index) => {
    await drag(reader, 1, [91, y], [265, y]);
    await click(reader, ".selection-toolbar button", 1);
    await click(reader, ".ai-run-button");
    await until(`mock request ${index + 1}`, () => pending[index]);
    assert.match(pending[index].request.text, new RegExp(`^${word}`));
    assert.equal(pending[index].request.targetLanguage, "zh");
  };
  await reader.open("assistant-source.pdf");
  await start("Alpha", 423, 0);
  await start("Bravo", 406, 1);
  pending[0].reply("stale selection");
  await delay(100);
  assert.equal(await result(), null);
  assert.deepEqual(await history(), []);
  const longAnswer = "https://example.test/" + "a".repeat(160);
  pending[1].reply(longAnswer);
  await until("matching AI result", async () => await result() === longAnswer);
  assert.equal(await reader.evaluate(`(() => {
    const panel = document.querySelector(".ai-panel");
    return panel.scrollWidth <= panel.clientWidth + 1;
  })()`), true);

  await click(reader, ".ai-mode-switch button", 1);
  await reader.evaluate('document.querySelector(".ai-question-input").focus()');
  await reader.win.webContents.debugger.sendCommand("Input.insertText", { text: "What does this mean?" });
  const questionInput = await reader.evaluate(`(() => {
    const input = document.querySelector(".ai-question-input");
    const style = getComputedStyle(input);
    return { value: input.value, style: style.outlineStyle, extent: parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset) };
  })()`);
  assert.equal(questionInput.value, "What does this mean?");
  assert.equal(questionInput.style, "solid");
  assert.ok(questionInput.extent <= 0, "The focus outline must stay inside the textarea.");

  await start("Charlie", 389, 2);
  await reader.open("assistant-other.pdf");
  await start("Delta", 372, 3);
  pending[2].reply("stale document");
  await delay(100);
  assert.equal(await result(), null);
  assert.deepEqual(await history(), []);
  pending[3].reply("new document answer");
  await until("new document AI result", async () => await result() === "new document answer");
  assert.equal((await history()).length, 1);
  await reader.close();
  console.log("Late AI replies stay out of the next selection and document.");
}

async function verifyThemes() {
  const themedTitleBar = Boolean(titleBarOptions.titleBarOverlay);
  const reader = await openReader({ themedTitleBar });
  const verifyTitleBar = async (reader, toolbar) => {
    if (!themedTitleBar) return;

    const titleBar = await reader.evaluate(`(() => {
      const style = getComputedStyle(document.documentElement);
      const bar = document.querySelector(".window-title-bar");
      const controls = navigator.windowControlsOverlay.getTitlebarAreaRect();
      return {
        visible: navigator.windowControlsOverlay.visible,
        height: bar.offsetHeight,
        dragRegion: getComputedStyle(bar.firstElementChild).getPropertyValue("-webkit-app-region"),
        background: getComputedStyle(bar).backgroundColor,
        toolbarTop: document.querySelector(".top-bar").getBoundingClientRect().top,
        titleWidth: bar.firstElementChild.getBoundingClientRect().width,
        availableWidth: controls.width,
        colors: {
          color: style.getPropertyValue("--chrome").trim(),
          symbolColor: style.getPropertyValue("--text").trim()
        }
      };
    })()`);
    assert.ok(titleBar.height > 0, JSON.stringify(titleBar));
    assert.equal(titleBar.toolbarTop, titleBar.height);
    assert.equal(titleBar.dragRegion, "drag");
    assert.equal(titleBar.titleWidth, titleBar.availableWidth);
    assert.equal(titleBar.background, toolbar);
    await until("native caption theme update", () => {
      const current = reader.titleBarColors.at(-1);
      return current?.color === titleBar.colors.color && current?.symbolColor === titleBar.colors.symbolColor;
    });
  };
  await click(reader, ".brand-open-button");
  const options = await reader.evaluate(`Array.from(document.querySelectorAll('select[name="app-theme"] option'), option => option.textContent)`);
  assert.deepEqual(options, ["默认（浅色）", "淡水玫瑰", "夏夜冷梦", "晨雾凝金", "青山松柏"]);

  for (const [id, scheme, workspace, toolbar, primary] of [
    ["default", "light", "rgb(255, 255, 255)", "rgb(248, 248, 248)", "rgb(0, 95, 184)"],
    ["rose", "light", "rgb(255, 252, 253)", "rgb(241, 223, 230)", "rgb(190, 217, 236)"],
    ["summer-night", "dark", "rgb(23, 54, 97)", "rgb(18, 43, 79)", "rgb(100, 81, 136)"],
    ["morning-gold", "light", "rgb(255, 254, 250)", "rgb(249, 247, 237)", "rgb(242, 205, 64)"],
    ["pine", "dark", "rgb(0, 55, 41)", "rgb(0, 45, 34)", "rgb(74, 121, 47)"]
  ]) {
    const active = await reader.evaluate(`(${(id) => {
      const menu = document.querySelector('select[name="app-theme"]');
      menu.value = id;
      menu.dispatchEvent(new Event("change", { bubbles: true }));
      const background = (selector) => getComputedStyle(document.querySelector(selector)).backgroundColor;
      return {
        stored: localStorage.getItem("mutsumi:app-theme"),
        scheme: getComputedStyle(document.documentElement).colorScheme,
        workspace: background(".reader-stage"),
        toolbar: background(".top-bar"),
        primary: background(".drop-target .primary-action")
      };
    }})(${JSON.stringify(id)})`);
    assert.deepEqual(active, { stored: id, scheme, workspace, toolbar, primary }, id);
    await verifyTitleBar(reader, toolbar);
  }
  await reader.close();

  const reopened = await openReader({ themedTitleBar });
  await click(reopened, ".brand-open-button");
  assert.equal(await reopened.evaluate(`document.querySelector('select[name="app-theme"]').value`), "pine");
  await verifyTitleBar(reopened, "rgb(0, 45, 34)");
  await reopened.open("theme-fixture.pdf");
  assert.equal(await reopened.evaluate(`getComputedStyle(document.querySelector('.page-layer canvas:not(.highlight-canvas)')).backgroundColor`), "rgb(255, 255, 255)");
  await reopened.close();
  console.log("Five themes switch immediately and restore on reopen, with white PDF paper in dark mode.");
}

async function verifyTranslationDirections() {
  const requests = [];
  const answers = ["1-D array", "1" + "+".repeat(120), "查找最大值"];
  ipcMain.removeHandler("translator:translate");
  ipcMain.handle("translator:translate", (_event, request) => {
    requests.push(request);
    return answers[requests.length - 1];
  });
  const reader = await openReader();
  await reader.open("translation-fixture.pdf", translationFixture());

  const translate = async (row, end, mode) => {
    await drag(reader, 1, [90, row], [end, row]);
    await click(reader, ".selection-toolbar button", 1);
    await reader.evaluate(`(() => {
      const menu = document.querySelector(".ai-settings select");
      menu.value = ${JSON.stringify(mode)};
      menu.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await click(reader, ".ai-run-button");
  };
  const waitForResult = (state) => until(`translation result ${state}`, () =>
    reader.evaluate(`Boolean(document.querySelector('.ai-result-placeholder.${state}'))`));

  for (const [index, row] of [423, 406, 389].entries()) {
    await translate(row, index === 2 ? 249 : 162, "local");
    await waitForResult(index === 1 ? "error" : "done");
    assert.equal(requests[index].sourceLanguage, index === 2 ? "en" : "zh", JSON.stringify(requests[index]));
    assert.equal(requests[index].targetLanguage, index === 2 ? "zh" : "en", JSON.stringify(requests[index]));
  }

  assert.match(requests[0].text.replace(/\s/g, ""), /1维的数组/);
  assert.match(requests[1].text.replace(/\s/g, ""), /求取最大值/);
  assert.equal(await reader.evaluate('document.querySelectorAll(".ai-history-card").length'), 2);

  const cloudRequests = [];
  ipcMain.removeHandler("assistant:run");
  ipcMain.handle("assistant:run", (_event, request) => {
    cloudRequests.push(request);
    return cloudRequests.length === 3
      ? { ok: false, error: "FREE_SERVICE_FAILED" }
      : { ok: true, value: "Cloud translation" };
  });

  await translate(423, 162, "cloud");
  await waitForResult("done");
  await translate(389, 249, "cloud");
  await waitForResult("done");
  assert.deepEqual(cloudRequests.map((request) => request.targetLanguage), ["en", "zh"]);

  answers.push("Find the maximum value.");
  await translate(406, 162, "auto");
  await waitForResult("done");
  assert.equal(cloudRequests[2].targetLanguage, "en");
  assert.equal(requests[3].sourceLanguage, "zh");
  assert.equal(requests[3].targetLanguage, "en");

  for (const mode of ["local", "cloud", "auto"]) {
    await translate(372, 240, mode);
    await waitForResult("error");
    assert.match(await reader.evaluate('document.querySelector(".ai-result-placeholder").textContent'), /暂不支持该语言/);
  }
  assert.equal(requests.length, 4);
  assert.equal(cloudRequests.length, 3);
  await reader.close();
  console.log("Local and cloud translate in both directions, auto fallback preserves direction, and unsupported languages never reach a provider.");
}

app.whenReady().then(async () => {
  process.env.PDF_READING_USER_DATA_DIR = profile;
  const whenReady = app.whenReady;
  // Register production IPC handlers without opening the visible production windows.
  app.whenReady = () => new Promise(() => {});
  try {
    require("../electron/main.cjs");
  } finally {
    app.whenReady = whenReady;
  }
  app.removeAllListeners("window-all-closed");
  await verify();
  await verifyInk();
  await verifyAssistant();
  await verifyThemes();
  await verifyTranslationDirections();
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  const windows = BrowserWindow.getAllWindows();
  for (const win of windows) win.destroy();
  app.exit(process.exitCode || 0);
});


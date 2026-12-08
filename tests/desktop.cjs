const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const electron = require("electron");
const { fixture } = require("./pdfFixture.cjs");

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

async function openReader() {
  const win = new BrowserWindow({
    width: 1440, height: 1000, show: false,
    webPreferences: {
      offscreen: true, backgroundThrottling: false, contextIsolation: true, sandbox: true,
      preload: path.join(root, "electron", "preload.cjs")
    }
  });
  const evaluate = (source) => win.webContents.executeJavaScript(source);
  await win.loadFile(path.join(root, "dist", "index.html"));
  await until("file picker", () => evaluate('Boolean(document.querySelector("input[type=file]"))'));
  assert.equal(await evaluate('typeof window.pdfReadingStorage.saveDocument'), "function");
  const open = async (name = fileName) => {
    await evaluate(`(${(name, base64) => {
      const bytes = Uint8Array.from(atob(base64), (value) => value.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], name, { type: "application/pdf", lastModified: 1 }));
      const input = document.querySelector("input[type=file]");
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }})(${JSON.stringify(name)}, ${JSON.stringify(pdf.toString("base64"))})`);
    await until("PDF page", () => evaluate('Boolean(document.querySelector(".page-input:enabled"))'));
  };
  win.webContents.debugger.attach("1.3");
  return {
    open, evaluate, win,
    close: () => {
      const closed = new Promise((resolve) => win.once("closed", resolve));
      win.close();
      return closed;
    }
  };
}

async function drag(reader, page, start, end, pathBetween = []) {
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
  await until("selection actions", () => evaluate('Boolean(document.querySelector(".selection-toolbar"))'));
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
  await reader.open();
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
    await drag(reader, 1, [91, y], [135, y]);
    await click(reader, ".selection-toolbar button", 1);
    await click(reader, ".ai-run-button");
    await until(`mock request ${index + 1}`, () => pending[index]);
    assert.match(pending[index].request.text, new RegExp(`^${word}`));
  };
  await reader.open("assistant-source.pdf");
  await start("Alpha", 423, 0);
  await start("Bravo", 406, 1);
  pending[0].reply("stale selection");
  await delay(100);
  assert.equal(await result(), null);
  assert.deepEqual(await history(), []);
  pending[1].reply("current answer");
  await until("matching AI result", async () => await result() === "current answer");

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
  const reader = await openReader();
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
  }
  await reader.close();

  const reopened = await openReader();
  await click(reopened, ".brand-open-button");
  assert.equal(await reopened.evaluate(`document.querySelector('select[name="app-theme"]').value`), "pine");
  await reopened.open("theme-fixture.pdf");
  assert.equal(await reopened.evaluate(`getComputedStyle(document.querySelector('.page-layer canvas:not(.highlight-canvas)')).backgroundColor`), "rgb(255, 255, 255)");
  await reopened.close();
  console.log("Five themes switch immediately and restore on reopen, with white PDF paper in dark mode.");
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
  await verifyAssistant();
  await verifyThemes();
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  const windows = BrowserWindow.getAllWindows();
  for (const win of windows) win.destroy();
  app.exit(process.exitCode || 0);
});


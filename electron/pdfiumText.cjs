const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { app } = require("electron");

const PDFIUM_TIMEOUT_MS = 15000;

function projectRoot() {
  return path.join(__dirname, "..");
}

function runtimeRoot() {
  if (app.isPackaged) return path.join(process.resourcesPath, "local-runtime", "pdfium");
  return path.join(projectRoot(), "local-runtime", "pdfium");
}

function scriptPath() {
  return path.join(runtimeRoot(), "pdfium_text.py");
}

function renderScriptPath() {
  return path.join(runtimeRoot(), "pdfium_render.py");
}

function selectScriptPath() {
  return path.join(runtimeRoot(), "pdfium_select.py");
}

function bundledPdfiumPath() {
  const sharedPython = path.join(runtimeRoot(), "..", "python", "python.exe");
  if (process.platform === "win32" && fs.existsSync(sharedPython)) return sharedPython;

  const executable = process.platform === "win32" ? "pdfium-runtime.exe" : "pdfium-runtime";
  return path.join(runtimeRoot(), executable);
}

function ensureDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}

function pdfiumCacheDir() {
  return ensureDirectory(path.join(app.getPath("userData"), "cache", "pdfium"));
}

function writeCachedPdf(data) {
  const buffer = Buffer.from(data);
  const hash = crypto.createHash("sha256").update(buffer).digest("hex");
  const filePath = path.join(pdfiumCacheDir(), `${hash}.pdf`);
  if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, buffer);
  return filePath;
}

function pdfiumEnv() {
  return {
    ...process.env,
    PYTHONIOENCODING: "utf-8",
    PYTHONUTF8: "1"
  };
}

function stringifyAsciiJson(value) {
  return JSON.stringify(value).replace(/[^\x00-\x7F]/g, (char) => {
    return `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`;
  });
}

function decodePdfiumOutput(chunks) {
  const buffer = Buffer.concat(chunks);
  if (!buffer.length) return "";

  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  if (!utf8.includes("\uFFFD")) return utf8;

  try {
    return new TextDecoder("gb18030", { fatal: false }).decode(buffer);
  } catch {
    return utf8;
  }
}

function pythonCandidates() {
  if (process.env.PDF_READING_PYTHON) return [[process.env.PDF_READING_PYTHON, []]];
  const roots = Array.from(new Set([
    projectRoot(),
    path.resolve(path.dirname(process.execPath), "..", "..")
  ]));
  const localCandidates = roots.flatMap((root) => [
    [path.join(root, ".venv-pdfium", "Scripts", "python.exe"), []],
    [path.join(root, ".venv-pdfium", "bin", "python"), []],
    [path.join(root, ".venv-argos", "Scripts", "python.exe"), []],
    [path.join(root, ".venv-argos", "bin", "python"), []],
  ]);

  return [
    ...localCandidates,
    ["python", []],
    ["py", ["-3"]]
  ];
}

function runPdfiumProcess(command, args, request, targetScript = scriptPath()) {
  return new Promise((resolve, reject) => {
    const childArgs = targetScript ? [...args, targetScript] : [...args];
    const child = spawn(command, childArgs, {
      env: pdfiumEnv(),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    const stdoutChunks = [];
    const stderrChunks = [];
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("PDFium text extraction timed out."));
    }, PDFIUM_TIMEOUT_MS);

    child.stdout.on("data", (chunk) => {
      stdoutChunks.push(Buffer.from(chunk));
    });

    child.stderr.on("data", (chunk) => {
      stderrChunks.push(Buffer.from(chunk));
    });

    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      const stdout = decodePdfiumOutput(stdoutChunks);
      const stderr = decodePdfiumOutput(stderrChunks);
      if (code !== 0) {
        reject(new Error(stderr.trim() || `PDFium text extraction exited with code ${code}.`));
        return;
      }

      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(error);
      }
    });

    child.stdin.on("error", () => {
      // The child exit handler reports startup and runtime failures.
    });
    child.stdin.end(stringifyAsciiJson(request));
  });
}

function runBundledPdfiumProcess(mode, request) {
  const command = bundledPdfiumPath();
  const args = path.basename(command) === "python.exe"
    ? ["-B", "-X", "utf8", path.join(runtimeRoot(), "pdfium_runtime.py"), mode]
    : [mode];
  return runPdfiumProcess(command, args, request, null);
}

async function extractPageTextWithPdfium(request) {
  const script = scriptPath();
  const bundledRuntime = bundledPdfiumPath();
  if (!fs.existsSync(script) && !fs.existsSync(bundledRuntime)) {
    throw new Error(`PDFium text runtime was not found: ${script}`);
  }

  const pdfPath = request.pdfPath || writeCachedPdf(request.data);
  const payload = {
    pdfPath,
    page: request.page,
    scale: request.scale,
    rotation: request.rotation
  };

  if (fs.existsSync(bundledRuntime)) {
    return runBundledPdfiumProcess("text", payload);
  }

  if (process.env.PDF_READING_PDFIUM_TEXT_COMMAND) {
    return runPdfiumProcess(process.env.PDF_READING_PDFIUM_TEXT_COMMAND, [], payload);
  }

  let lastError = null;
  for (const [command, args] of pythonCandidates()) {
    try {
      return await runPdfiumProcess(command, args, payload);
    } catch (error) {
      lastError = error;
    }
  }

  throw new Error(lastError?.message ?? "PDFium text extraction is unavailable.");
}

async function renderPageWithPdfium(request) {
  const script = renderScriptPath();
  const bundledRuntime = bundledPdfiumPath();
  if (!fs.existsSync(script) && !fs.existsSync(bundledRuntime)) {
    throw new Error(`PDFium render runtime was not found: ${script}`);
  }

  const pdfPath = request.pdfPath || writeCachedPdf(request.data);
  const payload = {
    pdfPath,
    page: request.page,
    scale: request.scale,
    rotation: request.rotation,
    annotations: Array.isArray(request.annotations) ? request.annotations : []
  };

  if (fs.existsSync(bundledRuntime)) {
    return runBundledPdfiumProcess("render", payload);
  }

  let lastError = null;
  for (const [command, args] of pythonCandidates()) {
    try {
      return await runPdfiumProcess(command, args, payload, script);
    } catch (error) {
      lastError = error;
    }
  }

  throw new Error(lastError?.message ?? "PDFium rendering is unavailable.");
}

async function selectTextWithPdfium(request) {
  const script = selectScriptPath();
  const bundledRuntime = bundledPdfiumPath();
  if (!fs.existsSync(script) && !fs.existsSync(bundledRuntime)) {
    throw new Error(`PDFium selection runtime was not found: ${script}`);
  }

  const pdfPath = request.pdfPath || writeCachedPdf(request.data);
  const payload = {
    pdfPath,
    page: request.page,
    scale: request.scale,
    rotation: request.rotation,
    start: request.start,
    end: request.end
  };

  if (fs.existsSync(bundledRuntime)) {
    return runBundledPdfiumProcess("select", payload);
  }

  let lastError = null;
  for (const [command, args] of pythonCandidates()) {
    try {
      return await runPdfiumProcess(command, args, payload, script);
    } catch (error) {
      lastError = error;
    }
  }

  throw new Error(lastError?.message ?? "PDFium text selection is unavailable.");
}

module.exports = {
  extractPageTextWithPdfium,
  renderPageWithPdfium,
  selectTextWithPdfium
};

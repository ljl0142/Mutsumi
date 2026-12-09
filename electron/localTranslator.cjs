const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const electron = require("electron");
const { connectTranslatorWorker, encodeTranslatorRequest } = require("./translatorWorker.cjs");

const app = electron.app ?? {
  isPackaged: false,
  getPath() {
    return projectRoot();
  }
};

let argosWorker = null;
let argosWorkerCommandKey = "";
const TRANSLATION_TIMEOUT_MS = 30000;

function projectRoot() {
  return path.join(__dirname, "..");
}

function bundledRuntimeRoot() {
  if (app.isPackaged) return path.join(process.resourcesPath, "local-runtime", "translator");
  return path.join(projectRoot(), "local-runtime", "translator");
}

function runtimeScriptPath() {
  return path.join(bundledRuntimeRoot(), "argos_translate.py");
}

function bundledTranslatorPath() {
  const executable = process.platform === "win32" ? "translator.exe" : "translator";
  return path.join(bundledRuntimeRoot(), executable);
}

function bundledPythonCandidates() {
  const runtimeRoot = bundledRuntimeRoot();
  if (process.platform === "win32") {
    return [
      path.join(runtimeRoot, "..", "python", "python.exe"),
      path.join(runtimeRoot, "python", "python.exe"),
      path.join(runtimeRoot, "python", "Scripts", "python.exe")
    ];
  }
  return [
    path.join(runtimeRoot, "python", "bin", "python"),
    path.join(runtimeRoot, "python", "python")
  ];
}

function bundledPythonPath() {
  return bundledPythonCandidates().find((candidate) => fs.existsSync(candidate)) ?? bundledPythonCandidates()[0];
}

function ensureDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}

function writableRuntimeDataRoot() {
  return app.isPackaged ? ensureDirectory(path.join(app.getPath("userData"), "runtime")) : projectRoot();
}

function directoryHasEntries(directory) {
  try {
    return fs.readdirSync(directory).length > 0;
  } catch {
    return false;
  }
}

function argosConfigHome() {
  const candidates = [
    path.join(app.getPath("userData"), "argos-config"),
    path.join(projectRoot(), ".argos-config")
  ];

  for (const candidate of candidates) {
    try {
      return ensureDirectory(candidate);
    } catch {
      // Try the next location.
    }
  }

  return projectRoot();
}

function translatorEnv() {
  const bundledArgosDataHome = path.join(bundledRuntimeRoot(), "argos-data");
  const bundledArgosPackageDir = path.join(bundledArgosDataHome, "argos-translate", "packages");
  const argosDataHome = app.isPackaged || directoryHasEntries(bundledArgosPackageDir)
    ? bundledArgosDataHome
    : path.join(projectRoot(), ".argos-data");
  const argosPackageDir = path.join(argosDataHome, "argos-translate", "packages");

  return {
    ...process.env,
    PYTHONIOENCODING: "utf-8",
    PYTHONUTF8: "1",
    XDG_DATA_HOME: argosDataHome,
    XDG_CONFIG_HOME: argosConfigHome(),
    XDG_CACHE_HOME: ensureDirectory(path.join(writableRuntimeDataRoot(), ".argos-cache")),
    ARGOS_PACKAGES_DIR: argosPackageDir
  };
}

function runTranslatorProcess(command, args, request) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: translatorEnv(),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    let stdout = "";
    let stderr = "";

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0 && stdout.trim()) {
        resolve(stdout.trim());
        return;
      }
      reject(new Error(stderr.trim() || `本地翻译进程已退出：${code}`));
    });

    child.stdin.end(encodeTranslatorRequest(request));
  });
}

function createTranslatorWorker(command, args) {
  const child = spawn(command, args, {
    env: translatorEnv(),
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true
  });

  const worker = connectTranslatorWorker(child, TRANSLATION_TIMEOUT_MS, () => {
    if (argosWorker === worker) {
      argosWorker = null;
      argosWorkerCommandKey = "";
    }
  });
  return worker;
}

function getTranslatorWorker(command, args) {
  const commandKey = `${command}\0${args.join("\0")}`;
  if (!argosWorker || argosWorkerCommandKey !== commandKey) {
    argosWorker?.stop(new Error("本地翻译进程已切换。"));
    argosWorker = createTranslatorWorker(command, args);
    argosWorkerCommandKey = commandKey;
  }
  return argosWorker;
}

async function translateWithLocalCommand(request) {
  return runTranslatorProcess(process.env.PDF_READING_TRANSLATOR_COMMAND, [], request);
}

async function translateWithBundledExecutable(request) {
  const translatorPath = bundledTranslatorPath();
  if (!fs.existsSync(translatorPath)) {
    throw new Error(`未找到内置翻译程序：${translatorPath}`);
  }

  return getTranslatorWorker(translatorPath, []).translate(request);
}

async function translateWithBundledPython(request) {
  const pythonPath = bundledPythonPath();
  const scriptPath = runtimeScriptPath();
  if (!fs.existsSync(pythonPath)) {
    throw new Error(`未找到内置 Python 运行时：${pythonPath}`);
  }
  if (!fs.existsSync(scriptPath)) {
    throw new Error(`未找到 Argos 翻译脚本：${scriptPath}`);
  }

  return getTranslatorWorker(pythonPath, ["-B", "-X", "utf8", scriptPath]).translate(request);
}

async function translateWithArgosPython(request) {
  const scriptPath = runtimeScriptPath();
  if (!fs.existsSync(scriptPath)) {
    throw new Error(`未找到 Argos 翻译脚本：${scriptPath}`);
  }

  const candidates = process.env.PDF_READING_PYTHON
    ? [[process.env.PDF_READING_PYTHON, [scriptPath]]]
    : [
        [path.join(projectRoot(), ".venv-argos", "Scripts", "python.exe"), [scriptPath]],
        [path.join(projectRoot(), ".venv-argos", "bin", "python"), [scriptPath]],
        ["python", [scriptPath]],
        ["py", ["-3", scriptPath]]
      ];

  let lastError = null;
  for (const [command, args] of candidates) {
    try {
      return await getTranslatorWorker(command, args).translate(request);
    } catch (error) {
      if (error.code === "TRANSLATION_TIMEOUT" || error.message.startsWith("Missing Argos language package:")) throw error;
      lastError = error;
    }
  }

  throw new Error(lastError?.message ?? "Argos Translate 不可用。");
}

async function translateLocally(request) {
  try {
    if (process.env.PDF_READING_TRANSLATOR_COMMAND) {
      return await translateWithLocalCommand(request);
    }

    const bundledPython = bundledPythonPath();
    if (fs.existsSync(bundledPython)) {
      return await translateWithBundledPython(request);
    }

    const bundledPath = bundledTranslatorPath();
    if (fs.existsSync(bundledPath)) {
      return await translateWithBundledExecutable(request);
    }

    return await translateWithArgosPython(request);
  } catch (error) {
    if (error.message.startsWith("Missing Argos language package:")) {
      throw new Error("LOCAL_TRANSLATION_MODEL_MISSING");
    }
    throw error;
  }
}

module.exports = {
  translateLocally
};

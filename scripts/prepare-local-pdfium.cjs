const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const sourceVenv = path.join(root, ".venv-argos");
const runtimeRoot = path.join(root, "local-runtime", "pdfium");
const buildRoot = path.join(root, ".builder-cache", "pyinstaller-pdfium");
const distRoot = path.join(buildRoot, "dist");
const workRoot = path.join(buildRoot, "work");
const specRoot = path.join(buildRoot, "spec");
const runtimeExecutable = path.join(runtimeRoot, process.platform === "win32" ? "pdfium-runtime.exe" : "pdfium-runtime");

function removeIfExists(target) {
  if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
}

function copyDirectory(source, target) {
  fs.cpSync(source, target, {
    recursive: true,
    filter: (sourcePath) => {
      const name = path.basename(sourcePath);
      if (name === "__pycache__") return false;
      if (name.endsWith(".pyc") || name.endsWith(".pyo")) return false;
      if (name === ".pytest_cache" || name === "pip-selfcheck.json") return false;
      return true;
    }
  });
}

function findPython() {
  const candidates = [
    path.join(sourceVenv, "Scripts", "python.exe"),
    path.join(sourceVenv, "bin", "python")
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: "pipe",
    ...options
  });

  if (result.status !== 0) {
    throw new Error(
      [
        `Command failed: ${command} ${args.join(" ")}`,
        result.stdout?.trim(),
        result.stderr?.trim()
      ].filter(Boolean).join("\n")
    );
  }

  return result;
}

function main() {
  const python = findPython();
  if (!python) {
    throw new Error("Missing .venv-argos. Install the local runtime dependencies first, then run this script again.");
  }

  const shouldRebuild = process.env.MUTSUMI_REBUILD_PDFIUM === "1" || !fs.existsSync(runtimeExecutable);
  if (!shouldRebuild) {
    console.log("Reusing existing PDFium runtime executable.");
    console.log(runtimeRoot);
    return;
  }

  console.log("Building PDFium runtime executable...");
  removeIfExists(buildRoot);
  fs.mkdirSync(distRoot, { recursive: true });
  fs.mkdirSync(workRoot, { recursive: true });
  fs.mkdirSync(specRoot, { recursive: true });

  run(python, [
    "-m",
    "PyInstaller",
    "--noconfirm",
    "--onedir",
    "--name",
    "pdfium-runtime",
    "--distpath",
    distRoot,
    "--workpath",
    workRoot,
    "--specpath",
    specRoot,
    "--collect-all",
    "pypdfium2",
    path.join(runtimeRoot, "pdfium_runtime.py")
  ]);

  removeIfExists(path.join(runtimeRoot, "_internal"));
  removeIfExists(runtimeExecutable);
  const builtRuntime = path.join(distRoot, "pdfium-runtime");
  copyDirectory(builtRuntime, runtimeRoot);

  console.log("PDFium runtime is ready.");
  console.log(runtimeRoot);
}

main();

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const sourceVenv = path.join(root, ".venv-argos");
const runtimeRoot = path.join(root, "local-runtime", "translator");
const runtimePackageDir = path.join(runtimeRoot, "argos-data", "argos-translate", "packages");
const legacyRuntimePython = path.join(runtimeRoot, "python");
const buildRoot = path.join(root, ".builder-cache", "pyinstaller-translator");
const distRoot = path.join(buildRoot, "dist");
const workRoot = path.join(buildRoot, "work");
const specRoot = path.join(buildRoot, "spec");
const runtimeExecutable = path.join(runtimeRoot, process.platform === "win32" ? "translator.exe" : "translator");

function removeIfExists(target) {
  if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
}

function copyDirectory(source, target, filter) {
  fs.cpSync(source, target, {
    recursive: true,
    filter: (sourcePath) => {
      const name = path.basename(sourcePath);
      if (name === "__pycache__") return false;
      if (name.endsWith(".pyc") || name.endsWith(".pyo")) return false;
      if (name === ".pytest_cache" || name === "pip-selfcheck.json") return false;
      return filter ? filter(sourcePath) : true;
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

function hasPackages(directory) {
  if (!fs.existsSync(directory)) return false;
  return fs.readdirSync(directory, { withFileTypes: true }).some((entry) => entry.isDirectory());
}

function queryArgosPackageDir(python) {
  const result = spawnSync(
    python,
    [
      "-c",
      "from argostranslate import settings; print(settings.package_data_dir)"
    ],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        PYTHONUTF8: "1",
        XDG_CONFIG_HOME: path.join(root, ".argos-config"),
        XDG_DATA_HOME: path.join(root, ".argos-data"),
        XDG_CACHE_HOME: path.join(root, ".argos-cache")
      }
    }
  );

  if (result.status === 0 && result.stdout.trim() && hasPackages(result.stdout.trim())) return result.stdout.trim();

  const fallback = path.join(process.env.USERPROFILE || "", ".local", "share", "argos-translate", "packages");
  if (hasPackages(fallback)) return fallback;

  return null;
}

function prepareLanguagePackages(python) {
  fs.mkdirSync(runtimePackageDir, { recursive: true });
  const source = queryArgosPackageDir(python);
  if (source && fs.realpathSync(source) !== fs.realpathSync(runtimePackageDir)) {
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
      const target = path.join(runtimePackageDir, entry.name);
      if (entry.isDirectory() && !fs.existsSync(target)) copyDirectory(path.join(source, entry.name), target);
    }
  }

  const result = run(python, [path.join(__dirname, "prepare-argos-models.py")], {
    env: {
      ...process.env,
      PYTHONIOENCODING: "utf-8",
      PYTHONUTF8: "1",
      XDG_CONFIG_HOME: path.join(root, ".argos-config"),
      XDG_DATA_HOME: path.join(root, ".argos-data"),
      XDG_CACHE_HOME: path.join(root, ".argos-cache"),
      ARGOS_PACKAGES_DIR: runtimePackageDir
    }
  });
  if (result.stdout.trim()) console.log(result.stdout.trim());
}

function main() {
  const python = findPython();
  if (!python) {
    throw new Error("Missing .venv-argos. Install Argos Translate first, then run this script again.");
  }

  fs.mkdirSync(runtimeRoot, { recursive: true });
  removeIfExists(legacyRuntimePython);

  const shouldRebuild = process.env.MUTSUMI_REBUILD_TRANSLATOR === "1" || !fs.existsSync(runtimeExecutable);
  if (shouldRebuild) {
    console.log("Building local translator executable...");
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
      "translator",
      "--distpath",
      distRoot,
      "--workpath",
      workRoot,
      "--specpath",
      specRoot,
      "--collect-all",
      "argostranslate",
      "--collect-all",
      "ctranslate2",
      "--collect-all",
      "sentencepiece",
      "--hidden-import",
      "stanza",
      "--hidden-import",
      "sacremoses",
      path.join(runtimeRoot, "argos_translate.py")
    ]);

    removeIfExists(path.join(runtimeRoot, "_internal"));
    removeIfExists(runtimeExecutable);
    const builtRuntime = path.join(distRoot, "translator");
    copyDirectory(builtRuntime, runtimeRoot);
  } else {
    console.log("Reusing existing local translator executable.");
  }

  prepareLanguagePackages(python);

  console.log("Local translator runtime is ready.");
  console.log(runtimeRoot);
}

main();

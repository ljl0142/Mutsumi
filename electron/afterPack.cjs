const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function projectRoot() {
  return path.join(__dirname, "..");
}

function findRcedit(root) {
  const candidates = [
    path.join(root, "node_modules", "electron-winstaller", "vendor", "rcedit.exe"),
    ...(fs.existsSync(path.join(root, ".builder-cache", "winCodeSign"))
      ? fs.readdirSync(path.join(root, ".builder-cache", "winCodeSign")).map((name) =>
          path.join(root, ".builder-cache", "winCodeSign", name, "rcedit-x64.exe")
        )
      : [])
  ];

  return candidates.find((candidate) => fs.existsSync(candidate));
}

function applyWindowsIcon(exePath) {
  const root = projectRoot();
  const iconPath = path.join(root, "build", "icon.ico");
  const rceditPath = findRcedit(root);

  if (!fs.existsSync(exePath) || !fs.existsSync(iconPath) || !rceditPath) return;

  const result = spawnSync(rceditPath, [exePath, "--set-icon", iconPath], {
    stdio: "inherit",
    windowsHide: true
  });

  if (result.status !== 0) {
    throw new Error(`Failed to apply Windows icon to ${exePath}`);
  }
}

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;
  const exePath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  applyWindowsIcon(exePath);
};

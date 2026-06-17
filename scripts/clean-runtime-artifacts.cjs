const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const targets = [
  path.join(root, "local-runtime", "pdfium", "__pycache__"),
  path.join(root, "local-runtime", "translator", "__pycache__")
];

for (const target of targets) {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
    console.log(`Removed ${target}`);
  }
}

function pruneCompiledFiles(directory) {
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      pruneCompiledFiles(entryPath);
      continue;
    }
    if (entry.name.endsWith('.pyc') || entry.name.endsWith('.pyo')) {
      fs.rmSync(entryPath, { force: true });
      console.log(`Removed ${entryPath}`);
    }
  }
}

pruneCompiledFiles(path.join(root, "local-runtime"));

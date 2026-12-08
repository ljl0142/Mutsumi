const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

function readVersion(filePath, paperKey) {
  let contents;
  try {
    contents = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }

  try {
    const data = JSON.parse(contents);
    if (data?.paperKey === paperKey && Array.isArray(data.annotations) && Array.isArray(data.sheetNotes)) {
      return { contents, data };
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  return { contents, data: null };
}

function replaceFile(filePath, contents) {
  const tempPath = path.join(path.dirname(filePath), `${randomUUID()}.tmp`);
  const descriptor = fs.openSync(tempPath, "wx");
  try {
    try {
      fs.writeFileSync(descriptor, contents, "utf8");
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    try {
      fs.unlinkSync(tempPath);
    } catch {
      // Keep the original write error if temporary file cleanup also fails.
    }
    throw error;
  }
}

function readDocument(filePath, paperKey) {
  return readVersion(filePath, paperKey)?.data ?? readVersion(`${filePath}.bak`, paperKey)?.data ?? null;
}

function writeDocument(filePath, data) {
  const previous = readVersion(filePath, data.paperKey);
  const backupPath = `${filePath}.bak`;
  if (previous?.data) {
    const { updatedAt: _previousUpdate, ...previousData } = previous.data;
    const { updatedAt: _update, ...nextData } = data;
    if (JSON.stringify(previousData) === JSON.stringify(nextData)) return;
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const contents = JSON.stringify(data, null, 2);
  if (previous?.data) {
    replaceFile(backupPath, previous.contents);
  } else if (previous && !readVersion(backupPath, data.paperKey)?.data) {
    // Older versions could leave a partial file. Keep it available for manual recovery.
    fs.writeFileSync(`${filePath}.${randomUUID()}.damaged`, previous.contents, { encoding: "utf8", flag: "wx" });
  }
  replaceFile(filePath, contents);
}

module.exports = { readDocument, writeDocument };

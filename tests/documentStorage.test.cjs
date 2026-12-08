const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { readDocument, writeDocument } = require("../electron/documentStorage.cjs");

test("a damaged primary recovers from the previous distinct save", (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mutsumi-document-test-"));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const primary = path.join(root, "documents", "manual.json");
  const paperKey = "manual.pdf:100:1";
  const first = { paperKey, annotations: [], sheetNotes: [], updatedAt: "2026-01-01", version: 2 };
  const second = { ...first, updatedAt: "2026-01-02", reading: { currentPage: 9 } };

  writeDocument(primary, first);
  writeDocument(primary, second);
  writeDocument(primary, { ...second, updatedAt: "2026-01-03" });
  assert.deepEqual(readDocument(primary, paperKey), second);
  fs.writeFileSync(primary, '{"paperKey":');
  assert.deepEqual(readDocument(primary, paperKey), first);
  writeDocument(primary, { ...first, updatedAt: "2026-01-04" });
  assert.deepEqual(JSON.parse(fs.readFileSync(`${primary}.bak`, "utf8")), first);
});

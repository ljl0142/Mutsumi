const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const { checkReleaseConfig } = require("../scripts/check-release-config.cjs");

test("release configuration requires a real HTTPS address in the bundled file", (context) => {
  const file = path.join(os.tmpdir(), `mutsumi-release-config-${randomUUID()}.json`);
  context.after(() => fs.rmSync(file, { force: true }));
  assert.throws(() => checkReleaseConfig(file), /缺少/);
  fs.writeFileSync(file, "{");
  assert.throws(() => checkReleaseConfig(file), /JSON/);
  for (const serviceUrl of ["http://localhost:6767", "https://api.example.com", "https://relay.mutsumi.test?key=secret"]) {
    fs.writeFileSync(file, JSON.stringify({ serviceUrl }));
    assert.throws(() => checkReleaseConfig(file), /HTTPS/);
  }
  fs.writeFileSync(file, '\uFEFF{"serviceUrl":"https://relay.mutsumi.test/api"}');
  assert.equal(checkReleaseConfig(file).pathname, "/api");
});

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { test } = require("node:test");
const { connectTranslatorWorker } = require("../electron/translatorWorker.cjs");

function makeChild() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => { child.killed = true; };
  return child;
}

test("a timed-out worker cannot return a result to another request", async () => {
  const oldChild = makeChild();
  let closed = 0;
  const oldWorker = connectTranslatorWorker(oldChild, 30, () => { closed += 1; });
  const first = oldWorker.translate({ text: "first" });
  const queued = oldWorker.translate({ text: "queued" });
  await Promise.all([first, queued].map((request) => assert.rejects(request, { code: "TRANSLATION_TIMEOUT" })));
  assert.equal(oldChild.killed, true);
  assert.equal(closed, 1);

  const nextChild = makeChild();
  const nextWorker = connectTranslatorWorker(nextChild, 1000, () => {});
  const next = nextWorker.translate({ text: "retry" });
  oldChild.stdout.write('{"ok":true,"result":"obsolete"}\n');
  oldChild.emit("close", 0);
  nextChild.stdout.write('{"ok":true,"result":"本地');
  nextChild.stdout.write('翻译"}\n');
  assert.equal(await next, "本地翻译");
  assert.equal(closed, 1);
});

test("a worker keeps successful and failed responses in request order", async () => {
  const child = makeChild();
  const worker = connectTranslatorWorker(child, 1000, () => {});
  const first = worker.translate({ text: "first" });
  const second = worker.translate({ text: "second" });
  const checkSecond = assert.rejects(second, /translation failed/);
  child.stdout.write('{"ok":true,"result":"first"}\n{"ok":false,"error":"translation failed"}\n');
  assert.equal(await first, "first");
  await checkSecond;
});

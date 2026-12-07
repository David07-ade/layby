const test = require("node:test");
const assert = require("node:assert/strict");
const { createChainClock, RESYNC_MS } = require("../src/clock.js");

function fakeProvider(blockTs) {
  let calls = 0;
  return {
    get calls() { return calls; },
    getBlock: async (tag) => (assert.equal(tag, "latest"), calls++, { number: 7, timestamp: blockTs() }),
  };
}

test("chain time = local clock − measured skew (a 68 s fast local clock reads as chain time)", async () => {
  let local = 1_000_068_000; // ms; 68 s ahead of the chain
  const p = fakeProvider(() => 1_000_000);
  const syncs = [];
  const c = createChainClock(p, { nowMs: () => local, onSync: (s) => syncs.push(s) });
  assert.equal(await c.now(), 1_000_000);
  assert.equal(c.skew, 68);
  assert.deepEqual(syncs, [{ skew: 68, block: 7, warn: true }]);
  local += 5_000;
  assert.equal(await c.now(), 1_000_005, "advances with the local clock between syncs");
  assert.equal(p.calls, 1);
});

test("re-measures the skew every RESYNC_MS", async () => {
  let local = 2_000_000_000;
  let chain = 2_000_000;
  const p = fakeProvider(() => chain);
  const c = createChainClock(p, { nowMs: () => local });
  await c.now();
  assert.equal(c.skew, 0);
  local += RESYNC_MS - 1;
  chain += 30; // local clock drifted 30 s slow relative to chain
  await c.now();
  assert.equal(p.calls, 1);
  local += 1;
  assert.equal(await c.now(), chain);
  assert.equal(p.calls, 2);
  assert.ok(Math.abs(c.skew - (RESYNC_MS / 1000 - 30)) < 1e-9);
});

test("a small skew does not warn", async () => {
  const syncs = [];
  const c = createChainClock(fakeProvider(() => 1000), { nowMs: () => 1_002_000, onSync: (s) => syncs.push(s) });
  await c.sync();
  assert.equal(syncs[0].warn, false);
});

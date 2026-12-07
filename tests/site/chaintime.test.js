const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../../site/lib/chaintime.js");

test("clock: chain time = local − skew; a 68 s fast visitor clock reads as chain time", async () => {
  let local = 5_000_068_000;
  let calls = 0;
  const c = T.createClock(async () => (calls++, { number: 1, timestamp: 5_000_000 }), { nowMs: () => local });
  assert.equal(c.nowSync(), 5_000_068, "before the first sync it is the local clock");
  assert.equal(await c.now(), 5_000_000);
  assert.equal(c.skew, 68);
  local += 10_000;
  assert.equal(await c.now(), 5_000_010);
  assert.equal(c.nowSync(), 5_000_010);
  assert.equal(calls, 1);
  local += T.RESYNC_MS;
  await c.now();
  assert.equal(calls, 2, "re-measured after RESYNC_MS");
});

test("clock: concurrent first calls share one measurement", async () => {
  let calls = 0;
  const c = T.createClock(async () => (calls++, { number: 1, timestamp: 100 }), { nowMs: () => 100_000 });
  await Promise.all([c.now(), c.now(), c.now()]);
  assert.equal(calls, 1);
});

test("approveTarget never shrinks an allowance: skip when it covers, else current + need", () => {
  assert.equal(T.approveTarget(750_000n, 250_000n), null, "remaining plan allowance already covers this payment");
  assert.equal(T.approveTarget(250_000n, 250_000n), null);
  assert.equal(T.approveTarget(100n, 250n), 350n);
  assert.equal(T.approveTarget(0n, 250n), 250n);
  // checkout of a second plan on the same account: plan 1's remaining allowance is kept
  assert.equal(T.approveTarget(750_000n, 1_000_000n), 1_750_000n);
});

test("chunkRanges never exceeds 1000 blocks", () => {
  assert.deepEqual(T.chunkRanges(0, 2500), [[0, 999], [1000, 1999], [2000, 2500]]);
  assert.deepEqual(T.chunkRanges(10, 10), [[10, 10]]);
  assert.deepEqual(T.chunkRanges(11, 10), []);
  for (const [a, b] of T.chunkRanges(5, 123456)) assert.ok(b - a + 1 <= 1000);
});

function chain(times) {
  let reads = 0;
  const getBlock = async (n) => (reads++, { number: n, timestamp: times(n) });
  return { getBlock, get reads() { return reads; } };
}

test("blockAtOrBefore: ~1 s blocks, found in a few reads", async () => {
  const ts = (n) => 1_000_000 + Math.floor(n * 1.01);
  const c = chain(ts);
  const top = 500_000;
  const target = ts(400_000) + 0; // exact hit
  const n = await T.blockAtOrBefore(target, { number: top, timestamp: ts(top) }, c.getBlock, 100);
  assert.ok(ts(n) <= target && ts(n + 1) > target, `n=${n}`);
  assert.ok(c.reads < 40, `reads=${c.reads}`);
});

test("blockAtOrBefore: faster blocks than 1/s (guess too late) still lands at or before", async () => {
  const ts = (n) => 1_000_000 + Math.floor(n / 2); // 2 blocks per second
  const c = chain(ts);
  const top = 100_000;
  const target = ts(20_000);
  const n = await T.blockAtOrBefore(target, { number: top, timestamp: ts(top) }, c.getBlock, 0);
  assert.ok(ts(n) <= target && ts(n + 1) > target, `n=${n}`);
});

test("blockAtOrBefore: before the floor returns the floor; after latest returns latest", async () => {
  const ts = (n) => 1000 + n;
  const c = chain(ts);
  assert.equal(await T.blockAtOrBefore(500, { number: 50, timestamp: ts(50) }, c.getBlock, 10), 10);
  assert.equal(await T.blockAtOrBefore(99999, { number: 50, timestamp: ts(50) }, c.getBlock, 10), 50);
});

test("planScanTime reaches before the checkout block (start may be 300 s after it)", () => {
  assert.equal(T.planScanTime(10_000), 10_000 - 300 - 60);
});

test("pool keeps order and limits concurrency", async () => {
  let inFlight = 0, peak = 0;
  const out = await T.pool([1, 2, 3, 4, 5, 6, 7, 8], 3, async (x) => {
    inFlight++; peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    return x * 2;
  });
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14, 16]);
  assert.ok(peak <= 3);
});

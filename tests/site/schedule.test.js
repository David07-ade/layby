const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../../site/lib/schedule.js");

const L = { price: 1_000_001n, downBps: 2500, count: 3, interval: 60, grace: 30 };

test("amounts sum to price for awkward prices, last takes the dust", () => {
  const a = [0, 1, 2, 3].map((k) => S.amountOf(L, k));
  assert.deepEqual(a, [250_000n, 250_000n, 250_000n, 250_001n]);
  assert.equal(a.reduce((x, y) => x + y, 0n), L.price);
});

test("windows match the contract", () => {
  assert.deepEqual(S.windowOf(L, 0, 1000), [0, 4600]);
  assert.deepEqual(S.windowOf(L, 2, 1000), [1120, 1150]);
});

test("active plan states: paid, grace, missed, upcoming", () => {
  const plan = { start: 1000, status: 2, paidCount: 1 };
  assert.deepEqual(S.rows(L, plan, 1125).map((r) => r.state), ["paid", "paid", "grace", "upcoming"]);
  assert.deepEqual(S.rows(L, plan, 1155).map((r) => r.state), ["paid", "paid", "missed", "upcoming"]);
});

test("settled plans", () => {
  assert.deepEqual(S.rows(L, { start: 1000, status: 3, paidCount: 3 }, 9999).map((r) => r.state), ["paid", "paid", "paid", "paid"]);
  assert.deepEqual(S.rows(L, { start: 1000, status: 4, paidCount: 1 }, 9999).map((r) => r.state), ["paid", "paid", "missed", "void"]);
  assert.deepEqual(S.rows(L, { start: 1000, status: 5, paidCount: 0 }, 1010).map((r) => r.state), ["paid", "void", "void", "void"]);
});

test("signing budget: min(240, interval - 45), never below 30", () => {
  assert.equal(S.maxSigning(120), 75);
  assert.equal(S.maxSigning(180), 135);
  assert.equal(S.maxSigning(604800), 240);
  assert.equal(S.maxSigning(60), 30);
});

test("preview before checkout", () => {
  const r = S.rows(L, null, 5000);
  assert.deepEqual(r.map((x) => x.state), ["now", "upcoming", "upcoming", "upcoming"]);
  assert.equal(r[3].at, 1);
  assert.equal(S.nowAt(L, { start: 1000 }, 1090), 0.5);
});

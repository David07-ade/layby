const test = require("node:test");
const assert = require("node:assert/strict");
const { pendingAction, bumpGasPrice, newEntry, replacedEntry, NonceTracker, nextAfterPending, REPLACE_AFTER_MS } = require("../src/pending.js");

const req = { to: "0x2222222222222222222222222222222222222222", data: "0x1234", gasLimit: 300000n };
const entry = newEntry({ kind: "collect", k: 1n, nonce: 7, hash: "0xaa", gasPrice: 1000n, req, nowMs: 1_000_000 });

test("newEntry is JSON-safe (no BigInt) and keeps what a replacement needs", () => {
  const round = JSON.parse(JSON.stringify(entry));
  assert.deepEqual(round, {
    kind: "collect", k: 1, nonce: 7, hash: "0xaa", hashes: ["0xaa"], sentAt: 1_000_000, gasPrice: "1000",
    req: { to: req.to, data: "0x1234", gasLimit: "300000" },
  });
});

test("pendingAction: mined / reverted from the receipt", () => {
  assert.equal(pendingAction(entry, { status: 1 }, 1_000_100, 7), "mined");
  assert.equal(pendingAction(entry, { status: 0 }, 1_000_100, 7), "reverted");
});

test("pendingAction: waits under 90s, replaces at 90s", () => {
  assert.equal(pendingAction(entry, null, 1_000_000 + REPLACE_AFTER_MS - 1, 7), "wait");
  assert.equal(pendingAction(entry, null, 1_000_000 + REPLACE_AFTER_MS, 7), "replace");
});

test("pendingAction: nonce consumed without any of our receipts → dropped", () => {
  assert.equal(pendingAction(entry, null, 1_000_100, 8), "dropped");
  assert.equal(pendingAction(entry, null, 1_000_100, 7), "wait");
});

test("bumpGasPrice: +25%, rounded up, at least +1 wei, never below the network price", () => {
  assert.equal(bumpGasPrice(1000n), 1250n);
  assert.equal(bumpGasPrice(1001n), 1252n);
  assert.equal(bumpGasPrice(1n), 2n);
  assert.equal(bumpGasPrice("1000", 5000n), 5000n);
});

test("replacedEntry keeps the nonce, records every hash and restarts the clock", () => {
  const r = replacedEntry(entry, { hash: "0xbb", gasPrice: 1250n, nowMs: 2_000_000 });
  assert.equal(r.nonce, 7);
  assert.deepEqual(r.hashes, ["0xaa", "0xbb"]);
  assert.equal(r.hash, "0xbb");
  assert.equal(r.sentAt, 2_000_000);
  assert.equal(r.gasPrice, "1250");
  assert.equal(r.replaced, 1);
  assert.equal(pendingAction(r, null, 2_000_000 + 1000, 7), "wait");
});

test("NonceTracker syncs from 'pending' once, increments locally, resyncs after reset", async () => {
  let calls = 0;
  const provider = { getTransactionCount: async (a, tag) => (assert.equal(tag, "pending"), calls++, 10 + calls * 100) };
  const n = new NonceTracker();
  assert.equal(await n.take(provider, "0x1"), 110);
  assert.equal(await n.take(provider, "0x1"), 111);
  assert.equal(calls, 1);
  n.reset();
  assert.equal(await n.take(provider, "0x1"), 210);
});

test("NonceTracker never reuses a persisted pending nonce: max(node pending count, max pending nonce + 1)", async () => {
  const provider = { getTransactionCount: async () => 5 };
  const pending = { 1: { nonce: 5 }, 2: { nonce: 8 }, 3: { nonce: "6" } };
  assert.equal(nextAfterPending(pending), 9);
  assert.equal(nextAfterPending({}), 0);
  const n = new NonceTracker();
  assert.equal(await n.take(provider, "0x1", pending), 9);
  assert.equal(await n.take(provider, "0x1", pending), 10);
  const m = new NonceTracker();
  assert.equal(await m.take({ getTransactionCount: async () => 12 }, "0x1", pending), 12, "node ahead wins");
});

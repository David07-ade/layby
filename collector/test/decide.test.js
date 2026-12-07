const test = require("node:test");
const assert = require("node:assert/strict");
const { decide, sessionLive, STALE_S, Mode } = require("../src/decide.js");

const VA = 1_000_000; // validAfter of the next instalment
const VB = VA + 120; // validBefore
const nd = { k: 1n, amount: 5_000000n, validAfter: BigInt(VA), validBefore: BigInt(VB) };
const settled = { k: 0n, amount: 0n, validAfter: 0n, validBefore: 0n };
const auth = { buyer: "0xb", mode: Mode.Auth, start: VA - 120 };
const pull = { buyer: "0xb", mode: Mode.Pull, start: VA - 120 };
const at = (block, wall = block) => ({ block, wall });

test("before window → wait until validAfter", () => {
  assert.deepEqual(decide(auth, nd, at(VA - 30), false), { type: "wait", at: VA });
  // exactly validAfter is still not due: collect needs block.timestamp > validAfter
  assert.deepEqual(decide(auth, nd, at(VA), false), { type: "wait", at: VA });
});

test("in window, Auth → collect", () => {
  assert.deepEqual(decide(auth, nd, at(VA + 1), false), { type: "collect" });
  assert.deepEqual(decide(auth, nd, at(VB - 1), false), { type: "collect" });
});

test("in window, Pull with session → userop", () => {
  assert.deepEqual(decide(pull, nd, at(VA + 5), true), { type: "userop" });
});

test("in window, Pull without session → wait (buyer pays) until validBefore", () => {
  assert.deepEqual(decide(pull, nd, at(VA + 5), false), { type: "wait", at: VB });
});

test("after validBefore → foreclose", () => {
  assert.deepEqual(decide(auth, nd, at(VB), false), { type: "foreclose" });
  assert.deepEqual(decide(pull, nd, at(VB + 500), true), { type: "foreclose" });
  assert.deepEqual(decide(pull, nd, at(VB + 500), false), { type: "foreclose" });
});

test("settled → wait with no time", () => {
  assert.deepEqual(decide(auth, settled, at(VB + 999), false), { type: "wait" });
});

test("decide keeps retrying until validBefore", () => {
  // decide is stateless: a reverted collect (low balance) yields collect again next tick,
  // every tick through the window, and foreclose once the window has closed.
  for (let t = VA + 1; t < VB; t += 10) {
    assert.equal(decide(auth, nd, at(t), false).type, "collect", `t=${t}`);
  }
  assert.equal(decide(auth, nd, at(VB), false).type, "foreclose");
});

test("idle chain: acts once the wall clock is STALE_S past validAfter", () => {
  const block = VA - 60; // last block is old
  assert.equal(decide(auth, nd, at(block, VA + STALE_S - 1), false).type, "wait");
  assert.deepEqual(decide(auth, nd, at(block, VA + STALE_S), false), { type: "collect" });
  assert.deepEqual(decide(pull, nd, at(block, VA + STALE_S), true), { type: "userop" });
});

test("idle chain: never collects after validBefore by wall clock; forecloses STALE_S later", () => {
  const block = VA - 60;
  // the tx would mine at ≈ wall time, past validBefore: do not collect
  assert.deepEqual(decide(auth, nd, at(block, VB), false), { type: "wait", at: VB + STALE_S });
  assert.deepEqual(decide(pull, nd, at(block, VB + 3), true), { type: "wait", at: VB + STALE_S });
  assert.deepEqual(decide(auth, nd, at(block, VB + STALE_S), false), { type: "foreclose" });
});

test("a single number for now means block = wall", () => {
  assert.deepEqual(decide(auth, nd, VA + 1, false), { type: "collect" });
});

test("sessionLive matches target, selector, plan, uses and validity", () => {
  const layby = "0x00000000000000000000000000000000000000aA";
  const sel = "0x12345678";
  const s = { target: layby, selector: sel, planId: 7n, validAfter: 0n, validUntil: 2000n, usesLeft: 3n };
  const ctx = { layby: layby.toLowerCase(), selector: sel, id: 7n, now: 1500 };
  assert.equal(sessionLive(s, ctx), true);
  assert.equal(sessionLive({ ...s, validUntil: 0n }, ctx), true, "0 = no expiry");
  assert.equal(sessionLive({ ...s, usesLeft: 0n }, ctx), false);
  assert.equal(sessionLive({ ...s, planId: 8n }, ctx), false);
  assert.equal(sessionLive({ ...s, target: "0x00000000000000000000000000000000000000bB" }, ctx), false);
  assert.equal(sessionLive({ ...s, selector: "0xdeadbeef" }, ctx), false);
  assert.equal(sessionLive({ ...s, validUntil: 1500n }, ctx), false, "expired");
  assert.equal(sessionLive({ ...s, validAfter: 1600n }, ctx), false, "not yet valid");
  assert.equal(sessionLive(null, ctx), false);
});

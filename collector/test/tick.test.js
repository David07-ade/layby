// checkPending / processPlan with a fake provider and wallet: the pending map and stuck-tx replacement.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ethers } = require("ethers");
const { makeContext, checkPending, processPlan } = require("../src/index.js");
const { loadState, saveState } = require("../src/scan.js");
const { userOpOutcome } = require("../src/act.js");
const { ENTRY_POINT_ABI } = require("../src/abi.js");

const LAYBY = "0x2222222222222222222222222222222222222222";
const EP = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
const ME = "0x3333333333333333333333333333333333333333";
const epIface = new ethers.Interface(ENTRY_POINT_ABI);

function setup({ receipts = {}, confirmed = 7, gasPrice = 1000n, pending = {}, nowMs = 1_000_000 } = {}) {
  const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "layby-tick-")), "state.json");
  saveState(statePath, { layby: LAYBY, cursor: 10, plans: {}, done: [], pending });
  const sent = [];
  const lines = [];
  const provider = {
    getTransactionCount: async (a, tag) => (tag === "latest" ? confirmed : confirmed + 1),
    getTransactionReceipt: async (h) => receipts[h] ?? null,
    send: async (m) => (m === "eth_gasPrice" ? ethers.toBeHex(gasPrice) : null),
  };
  const wallet = {
    address: ME,
    provider,
    sendTransaction: async (tx) => (sent.push(tx), { hash: `0xnew${sent.length}` }),
  };
  const ctx = makeContext({ wallet, laybyAddr: LAYBY, entryPointAddr: EP, statePath, log: (l) => lines.push(l), nowMs: () => nowMs });
  return { ctx, sent, lines, statePath };
}

const entry = (over = {}) => ({
  kind: "collect", k: 1, nonce: 7, hash: "0xaa", hashes: ["0xaa"], sentAt: 1_000_000, gasPrice: "1000",
  req: { to: LAYBY, data: "0x1234", gasLimit: "300000" }, ...over,
});

test("a stuck tx (> 90s, no receipt) is replaced at the same nonce with +25% gas price, and persisted", async () => {
  const { ctx, sent, lines, statePath } = setup({ pending: { 3: entry() }, nowMs: 1_000_000 + 90_000, gasPrice: 900n });
  await checkPending(ctx);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].nonce, 7);
  assert.equal(sent[0].gasPrice, 1250n);
  assert.equal(sent[0].to, LAYBY);
  assert.equal(sent[0].data, "0x1234");
  assert.equal(sent[0].gasLimit, 300000n);
  assert.equal(lines[0].status, "replaced");
  const saved = loadState(statePath, LAYBY).pending["3"];
  assert.deepEqual(saved.hashes, ["0xaa", "0xnew1"]);
  assert.equal(saved.nonce, 7);
  assert.equal(saved.gasPrice, "1250");
});

test("a young pending tx is left alone", async () => {
  const { ctx, sent, lines } = setup({ pending: { 3: entry() }, nowMs: 1_000_000 + 30_000 });
  await checkPending(ctx);
  assert.equal(sent.length, 0);
  assert.equal(lines.length, 0);
  assert.ok(ctx.pending["3"]);
});

test("a receipt for any of the hashes (even the original after a replacement) clears the entry", async () => {
  const e = entry({ hash: "0xbb", hashes: ["0xaa", "0xbb"] });
  const { ctx, lines, statePath } = setup({ pending: { 3: e }, receipts: { "0xaa": { status: 1, hash: "0xaa", logs: [] } }, confirmed: 8 });
  await checkPending(ctx);
  assert.deepEqual(lines.map((l) => [l.id, l.action, l.status, l.tx]), [["3", "collect", "mined", "0xaa"]]);
  assert.deepEqual(loadState(statePath, LAYBY).pending, {});
});

test("a reverted receipt is logged as failed and cleared; the plan can be tried again", async () => {
  const { ctx, lines } = setup({ pending: { 3: entry() }, receipts: { "0xaa": { status: 0, hash: "0xaa", logs: [] } }, confirmed: 8 });
  await checkPending(ctx);
  assert.equal(lines[0].status, "failed");
  assert.equal(ctx.pending["3"], undefined);
});

test("nonce consumed with no receipt for our hashes → dropped", async () => {
  const { ctx, lines } = setup({ pending: { 3: entry() }, confirmed: 8 });
  await checkPending(ctx);
  assert.equal(lines[0].status, "dropped");
  assert.equal(ctx.pending["3"], undefined);
});

test("a mined handleOps with no matching UserOperationEvent counts as failed", async () => {
  const e = entry({ kind: "userop", userOpHash: ethers.ZeroHash.replace(/0$/, "1") });
  const { ctx, lines } = setup({ pending: { 3: e }, receipts: { "0xaa": { status: 1, hash: "0xaa", logs: [] } }, confirmed: 8 });
  await checkPending(ctx);
  assert.equal(lines[0].status, "failed");
  assert.match(lines[0].error, /no UserOperationEvent/);
});

test("processPlan skips a plan that has a pending tx (no reads, no send)", async () => {
  const { ctx, sent } = setup({ pending: { 3: entry() } });
  const r = await processPlan(ctx, 3n, { buyer: ME, mode: 0, start: 1 });
  assert.deepEqual(r, { type: "pending", tx: "0xaa" });
  assert.equal(sent.length, 0);
});

test("userOpOutcome: success, inner failure, missing event", () => {
  const h = ethers.keccak256("0x01");
  const log = (success, hash = h) => {
    const { data, topics } = epIface.encodeEventLog("UserOperationEvent", [hash, ME, ethers.ZeroAddress, 0n, success, 1n, 1n]);
    return { address: EP, data, topics };
  };
  assert.deepEqual(userOpOutcome({ logs: [log(true)] }, h), { ok: true });
  assert.equal(userOpOutcome({ logs: [log(false)] }, h).ok, false);
  assert.equal(userOpOutcome({ logs: [log(true, ethers.keccak256("0x02"))] }, h).ok, false);
  assert.equal(userOpOutcome({ logs: [] }, h).ok, false);
});

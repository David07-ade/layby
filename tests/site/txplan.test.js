// The smart-account batches: never shrink the account's allowance to Layby (final review C3).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { ethers } = require("ethers");
const P = require("../../site/lib/txplan.js");

// site/lib/abi.js assigns window.LaybyABI; load it in a sandbox.
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../../site/lib/abi.js"), "utf8"), sandbox);
const ABI = sandbox.window.LaybyABI;
const TI = new ethers.Interface(ABI.token);
const LI = new ethers.Interface(ABI.layby);
const AI = new ethers.Interface(ABI.account);

const token = "0x456569838f1d43009A91ebA4263147Afd7233483";
const layby = "0x00000000000000000000000000000000000000aa";
const account = "0x00000000000000000000000000000000000000cc";
const collector = "0x00000000000000000000000000000000000000dd";

test("pay now: allowance already covers the instalment → no approve, just payNext", () => {
  // after checkout the allowance is price − down, i.e. exactly the remaining instalments
  const b = P.payNowBatch(ethers, ABI, { token, layby, id: 3, amount: 250_000n, allowance: 750_000n });
  assert.equal(b.approve, null);
  assert.deepEqual(b.targets, [layby]);
  assert.equal(LI.parseTransaction({ data: b.datas[0] }).name, "payNext");
});

test("pay now: allowance short → approve current + amount (never just `amount`)", () => {
  const b = P.payNowBatch(ethers, ABI, { token, layby, id: 3, amount: 250_000n, allowance: 100_000n });
  assert.deepEqual(b.targets, [token, layby]);
  const ap = TI.parseTransaction({ data: b.datas[0] });
  assert.equal(ap.name, "approve");
  assert.equal(ap.args[0], ethers.getAddress(layby));
  assert.equal(ap.args[1], 350_000n);
  assert.equal(LI.parseTransaction({ data: b.datas[1] }).args[0], 3n);
});

test("checkout from the account: approve existing allowance + price, and a session for this plan only", () => {
  const listing = { price: 1_000_000n, interval: 120, count: 3 };
  const b = P.checkoutAccountBatch(ethers, ABI, {
    token, layby, account, id: 7, start: 1000, listing, allowance: 500_000n, collector, lastBefore: 1000 + 360 + 60,
  });
  assert.deepEqual(b.targets, [token, layby, account]);
  assert.equal(TI.parseTransaction({ data: b.datas[0] }).args[1], 1_500_000n, "plan 1's remaining allowance is kept");
  const co = LI.parseTransaction({ data: b.datas[1] });
  assert.equal(co.name, "checkout");
  assert.deepEqual([co.args[0], co.args[1]], [7n, 1000n]);
  const add = AI.parseTransaction({ data: b.datas[2] });
  assert.equal(add.name, "addSession");
  assert.equal(add.args[0], ethers.getAddress(collector));
  assert.equal(add.args[1].planId, 7n);
  assert.equal(add.args[1].validAfter, 1120n);
  assert.equal(add.args[1].usesLeft, 3n);
});

test("checkout without a configured collector: no session", () => {
  const b = P.checkoutAccountBatch(ethers, ABI, {
    token, layby, account, id: 7, start: 1000, listing: { price: 10n, interval: 120, count: 1 }, allowance: 0n, collector: null, lastBefore: 2000,
  });
  assert.equal(b.targets.length, 2);
  assert.equal(b.session, null);
});

test("account ABI: sessions and revoke are per (key, plan)", () => {
  assert.equal(AI.getFunction("sessions").inputs.length, 2);
  assert.equal(AI.getFunction("revokeSession").inputs.length, 2);
  assert.ok(AI.getEvent("SessionRevoked").inputs[1].indexed);
});

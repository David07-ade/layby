// Plain-language error mapping for the site. Run: node --test "tests/site/*.test.js"
const test = require("node:test");
const assert = require("node:assert/strict");
const { friendly, codeOf } = require("../../site/lib/errors.js");

// Shapes ethers v6 and injected wallets actually produce.
const revertNamed = (name) => ({ code: "CALL_EXCEPTION", revert: { name, args: [] }, shortMessage: `execution reverted: ${name}()` });
const revertData = (data) => ({ code: "CALL_EXCEPTION", data, shortMessage: "execution reverted (unknown custom error)" });
const nestedData = (data) => ({ code: "UNKNOWN_ERROR", error: { code: -32603, message: "Internal JSON-RPC error.", data: { data } } });

test("NotDue by name", () => {
  assert.equal(friendly(revertNamed("NotDue")), "This payment isn't due yet.");
});

test("NotDue by 4-byte selector, top-level and nested in a wallet error", () => {
  assert.equal(friendly(revertData("0x47a2375f")), "This payment isn't due yet.");
  assert.equal(friendly(nestedData("0x47a2375f")), "This payment isn't due yet.");
});

test("NotDue from a raw message string", () => {
  assert.equal(friendly(new Error('execution reverted: custom error "NotDue()"')), "This payment isn't due yet.");
});

test("rejected signature (ethers ACTION_REJECTED)", () => {
  assert.equal(friendly({ code: "ACTION_REJECTED", shortMessage: "user rejected action" }),
    "You closed the wallet prompt. Nothing was paid.");
});

test("rejected signature (EIP-1193 4001, OKX-style message)", () => {
  assert.equal(friendly({ code: 4001, message: "User rejected the request." }),
    "You closed the wallet prompt. Nothing was paid.");
  assert.equal(friendly({ info: { error: { code: 4001 } } }),
    "You closed the wallet prompt. Nothing was paid.");
});

test("low tUSD8 with a deadline", () => {
  const err = { code: "CALL_EXCEPTION", reason: "ERC20: transfer amount exceeds balance" };
  assert.equal(friendly(err, { deadline: "14 Dec 14:05" }),
    "Not enough tUSD8 for this payment. Top up before 14 Dec 14:05.");
});

test("low tUSD8 via OZ ERC20InsufficientBalance selector, no deadline", () => {
  const data = "0xe450d38c" + "0".repeat(192);
  assert.equal(friendly(revertData(data)), "Not enough tUSD8 for this payment. Top up and try again.");
});

test("other contract errors are plain sentences", () => {
  assert.equal(friendly(revertNamed("WindowClosed")), "The time to make this payment has passed.");
  assert.equal(friendly(revertNamed("WrongStatus")), "This plan or listing isn't in a state that allows that right now.");
  assert.equal(friendly(revertNamed("BadSignature")), "A signature didn't match your wallet. Nothing was paid. Please try again.");
  assert.equal(friendly(revertNamed("BadPlan")), "Those plan settings aren't allowed. Check the number of payments, interval and grace period.");
  assert.equal(friendly(revertNamed("NotBuyer")), "Only the buyer on this plan can do that.");
  assert.equal(friendly(revertNamed("NotMerchant")), "Only the seller of this item can do that.");
  assert.equal(friendly(revertData("0x0a3e7057")), "Layby doesn't accept items from that collection yet.");
});

test("token authorisation already used or cancelled", () => {
  assert.equal(friendly({ reason: "FiatTokenV2: authorization is used or canceled" }),
    "That payment was already made or its authorisation was cancelled.");
});

test("not enough tQDAY for gas", () => {
  assert.equal(friendly({ code: "INSUFFICIENT_FUNDS" }),
    "Not enough tQDAY to pay the network fee. Get some from the faucet and try again.");
});

test("unknown error falls back with a short code", () => {
  const msg = friendly(new Error("kaboom"));
  assert.match(msg, /^Something went wrong\. Nothing was charged\. \(code [A-Z0-9_-]{2,24}\)$/);
});

test("unknown custom error shows its selector as the code", () => {
  assert.equal(friendly(revertData("0xdeadbeef")), "Something went wrong. Nothing was charged. (code 0xdeadbeef)");
});

test("codeOf prefers the revert selector, then the ethers code", () => {
  assert.equal(codeOf({ code: "NETWORK_ERROR" }), "NETWORK_ERROR");
  assert.equal(codeOf(revertData("0x12345678aa")), "0x12345678");
  assert.equal(codeOf(null), "E0");
});

test("our own plain-language errors pass through unchanged", () => {
  const { plain } = require("../../site/lib/errors.js");
  assert.equal(friendly(plain("Give the item a name.")), "Give the item a name.");
});

test("null and strings do not throw", () => {
  assert.match(friendly(null), /^Something went wrong/);
  assert.equal(friendly("user rejected"), "You closed the wallet prompt. Nothing was paid.");
});

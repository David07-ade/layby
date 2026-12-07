// Plain-language errors: every case from tests/site/errors.test.js, plus viem's error shapes.
import { describe, expect, it } from "vitest";
import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, decodeErrorResult, encodeErrorResult } from "viem";
import { codeOf, friendly, plain } from "../src/lib/errors";
import { laybyAbi } from "../src/abi/layby";
import { tokenAbi } from "../src/abi/token";

const revertNamed = (name: string) => ({ code: "CALL_EXCEPTION", revert: { name, args: [] }, shortMessage: `execution reverted: ${name}()` });
const revertData = (data: string) => ({ code: "CALL_EXCEPTION", data, shortMessage: "execution reverted (unknown custom error)" });
const nestedData = (data: string) => ({ code: "UNKNOWN_ERROR", error: { code: -32603, message: "Internal JSON-RPC error.", data: { data } } });

describe("errors (cases ported from the old site)", () => {
  it("NotDue by name, selector, nested and raw message", () => {
    expect(friendly(revertNamed("NotDue"))).toBe("This payment isn't due yet.");
    expect(friendly(revertData("0x47a2375f"))).toBe("This payment isn't due yet.");
    expect(friendly(nestedData("0x47a2375f"))).toBe("This payment isn't due yet.");
    expect(friendly(new Error('execution reverted: custom error "NotDue()"'))).toBe("This payment isn't due yet.");
  });

  it("rejections", () => {
    const msg = "You closed the wallet prompt. Nothing was paid.";
    expect(friendly({ code: "ACTION_REJECTED", shortMessage: "user rejected action" })).toBe(msg);
    expect(friendly({ code: 4001, message: "User rejected the request." })).toBe(msg);
    expect(friendly({ info: { error: { code: 4001 } } })).toBe(msg);
    expect(friendly("user rejected")).toBe(msg);
  });

  it("low tUSD8 with and without a deadline", () => {
    expect(friendly({ code: "CALL_EXCEPTION", reason: "ERC20: transfer amount exceeds balance" }, { deadline: "14 Dec 14:05" })).toBe(
      "Not enough tUSD8 for this payment. Top up before 14 Dec 14:05.",
    );
    expect(friendly(revertData("0xe450d38c" + "0".repeat(192)))).toBe("Not enough tUSD8 for this payment. Top up and try again.");
  });

  it("other contract errors are plain sentences", () => {
    expect(friendly(revertNamed("WindowClosed"))).toBe("The time to make this payment has passed.");
    expect(friendly(revertNamed("WrongStatus"))).toBe("This plan or listing isn't in a state that allows that right now.");
    expect(friendly(revertNamed("BadSignature"))).toBe("A signature didn't match your wallet. Nothing was paid. Please try again.");
    expect(friendly(revertNamed("BadPlan"))).toBe("Those plan settings aren't allowed. Check the number of payments, interval and grace period.");
    expect(friendly(revertNamed("NotBuyer"))).toBe("Only the buyer on this plan can do that.");
    expect(friendly(revertNamed("NotMerchant"))).toBe("Only the seller of this item can do that.");
    expect(friendly(revertData("0x0a3e7057"))).toBe("Layby doesn't accept items from that collection yet.");
  });

  it("token authorisation used, gas, unknowns, codes, plain passthrough", () => {
    expect(friendly({ reason: "FiatTokenV2: authorization is used or canceled" })).toBe("That payment was already made or its authorisation was cancelled.");
    expect(friendly({ code: "INSUFFICIENT_FUNDS" })).toBe("Not enough tQDAY to pay the network fee. Get some from the faucet and try again.");
    expect(friendly(new Error("kaboom"))).toMatch(/^Something went wrong\. Nothing was charged\. \(code [A-Z0-9_-]{2,24}\)$/);
    expect(friendly(revertData("0xdeadbeef"))).toBe("Something went wrong. Nothing was charged. (code 0xdeadbeef)");
    expect(codeOf({ code: "NETWORK_ERROR" })).toBe("NETWORK_ERROR");
    expect(codeOf(revertData("0x12345678aa"))).toBe("0x12345678");
    expect(codeOf(null)).toBe("E0");
    expect(friendly(plain("Give the item a name."))).toBe("Give the item a name.");
    expect(friendly(null)).toMatch(/^Something went wrong/);
  });

  it("selectors in the table match the real ABI", () => {
    for (const [name, sel] of [["NotDue", "0x47a2375f"], ["WindowClosed", "0x2f23cfcd"], ["WrongStatus", "0x8e78f0cb"], ["BadSignature", "0x5cd5d233"], ["BadPlan", "0x2171b80b"], ["NotBuyer", "0x472e017e"], ["NotMerchant", "0x3b6405f4"], ["NftNotAllowed", "0x0a3e7057"]] as const) {
      expect(encodeErrorResult({ abi: laybyAbi, errorName: name })).toBe(sel);
    }
  });
});

describe("errors (viem shapes)", () => {
  it("ContractFunctionRevertedError with a decoded Layby error", () => {
    const data = encodeErrorResult({ abi: laybyAbi, errorName: "WindowClosed" });
    const inner = new ContractFunctionRevertedError({ abi: laybyAbi, data, functionName: "payNext" });
    const outer = new BaseError("The contract function \"payNext\" reverted.", { cause: inner });
    expect(friendly(outer)).toBe("The time to make this payment has passed.");
  });

  it("ContractFunctionRevertedError for low balance gets the deadline", () => {
    const data = encodeErrorResult({ abi: tokenAbi, errorName: "ERC20InsufficientBalance", args: ["0x0000000000000000000000000000000000000001", 1n, 2n] });
    expect(decodeErrorResult({ abi: tokenAbi, data }).errorName).toBe("ERC20InsufficientBalance");
    const err = new BaseError("reverted", { cause: new ContractFunctionRevertedError({ abi: tokenAbi, data, functionName: "transfer" }) });
    expect(friendly(err, { deadline: "9 Dec 10:00" })).toBe("Not enough tUSD8 for this payment. Top up before 9 Dec 10:00.");
  });

  it("UserRejectedRequestError", () => {
    const err = new BaseError("Request failed", { cause: new UserRejectedRequestError(new Error("User denied")) });
    expect(friendly(err)).toBe("You closed the wallet prompt. Nothing was paid.");
  });
});

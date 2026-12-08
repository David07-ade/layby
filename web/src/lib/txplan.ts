// The call batches a buyer's smart account sends. Ported from site/lib/txplan.js.
// Rule: never shrink the account's allowance to Layby (tUSD8's approve SETS the allowance, and what is
// already approved is what the collector's later payNext calls, for this and other plans, will pull).
import { encodeFunctionData, toFunctionSelector, type Address, type Hex } from "viem";
import { laybyAbi } from "../abi/layby";
import { tokenAbi } from "../abi/token";
import { accountAbi } from "../abi/account";
import { approveTarget } from "./chaintime";

export const PAY_NEXT_SELECTOR = toFunctionSelector("payNext(uint256)");

/** Pay the next instalment now from the account: [approve?, payNext]. */
export function payNowBatch(o: { token: Address; layby: Address; id: bigint; amount: bigint; allowance: bigint }) {
  const targets: Address[] = [];
  const datas: Hex[] = [];
  const target = approveTarget(o.allowance, o.amount);
  if (target !== null) {
    targets.push(o.token);
    datas.push(encodeFunctionData({ abi: tokenAbi, functionName: "approve", args: [o.layby, target] }));
  }
  targets.push(o.layby);
  datas.push(encodeFunctionData({ abi: laybyAbi, functionName: "payNext", args: [o.id] }));
  return { targets, datas, approve: target };
}

/** Checkout from the account: approve (allowance + price), checkout, and a collector session for this plan. */
export function checkoutAccountBatch(o: {
  token: Address;
  layby: Address;
  account: Address;
  id: bigint;
  start: bigint;
  price: bigint;
  interval: number;
  count: number;
  allowance: bigint;
  collector: Address | null;
  lastBefore: number;
}) {
  const approve = o.allowance + o.price;
  const targets: Address[] = [o.token, o.layby];
  const datas: Hex[] = [
    encodeFunctionData({ abi: tokenAbi, functionName: "approve", args: [o.layby, approve] }),
    encodeFunctionData({ abi: laybyAbi, functionName: "checkout", args: [o.id, o.start] }),
  ];
  let session = null;
  if (o.collector) {
    session = {
      target: o.layby,
      selector: PAY_NEXT_SELECTOR,
      planId: o.id,
      validAfter: Number(o.start) + o.interval,
      validUntil: o.lastBefore,
      usesLeft: o.count,
    };
    targets.push(o.account);
    datas.push(encodeFunctionData({ abi: accountAbi, functionName: "addSession", args: [o.collector, session] }));
  }
  return { targets, datas, approve, session };
}

/**
 * Suggested "Add tUSD8" amount for a smart account: what a plan still needs there (its price minus what the
 * account holds, or the whole price if it already holds enough for another), or 1 tUSD8 with no plan in mind,
 * never more than the wallet holds.
 */
export function topUpDefault(wallet: bigint, price: bigint | null, accountBalance: bigint): bigint {
  const one = 1_000_000n;
  const need = price == null ? one : price > accountBalance ? price - accountBalance : price;
  return wallet < need ? wallet : need;
}

// Schedule maths: must equal Layby.amountOf / windowOf / _unwind and the old site's schedule.js.
import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { amountOf, markStopped, maxSigning, nowAt, refundOf, rows, windowOf } from "../src/lib/schedule";
import { duration, parseUnits, planSummary, units } from "../src/lib/format";
import { checkoutAccountBatch, payNowBatch, PAY_NEXT_SELECTOR, topUpDefault } from "../src/lib/txplan";
import { decodeFunctionData } from "viem";
import { laybyAbi } from "../src/abi/layby";
import { tokenAbi } from "../src/abi/token";
import { accountAbi } from "../src/abi/account";

const require = createRequire(import.meta.url);
const OLD = require("../../site/lib/schedule.js");

const L = { price: 200_000_000n, downBps: 2000, count: 4, interval: 604800, grace: 259200, restockBps: 1000 };

describe("amounts", () => {
  it("down payment, equal instalments, dust on the last", () => {
    expect(amountOf(L, 0)).toBe(40_000_000n);
    expect([1, 2, 3, 4].map((k) => amountOf(L, k))).toEqual([40_000_000n, 40_000_000n, 40_000_000n, 40_000_000n]);
    const odd = { price: 100n, downBps: 2500, count: 3 };
    expect([0, 1, 2, 3].map((k) => amountOf(odd, k))).toEqual([25n, 25n, 25n, 25n]);
    const dusty = { price: 1_000_001n, downBps: 3333, count: 7 };
    const all = Array.from({ length: 8 }, (_, k) => amountOf(dusty, k));
    expect(all.reduce((a, b) => a + b, 0n)).toBe(1_000_001n);
  });

  it("windows match the contract", () => {
    expect(windowOf(L, 0, 1000)).toEqual([0, 4600]);
    expect(windowOf(L, 2, 1000)).toEqual([1000 + 2 * 604800, 1000 + 2 * 604800 + 259200]);
  });
});

describe("rows", () => {
  const start = 1_000_000;
  it("preview before checkout: down payment now, the rest upcoming", () => {
    expect(rows(L, null, start).map((r) => r.state)).toEqual(["now", "upcoming", "upcoming", "upcoming", "upcoming"]);
  });
  it("active plan in grace, then missed", () => {
    const plan = { start, status: 2, paidCount: 1 };
    const inGrace = start + 2 * 604800 + 10;
    expect(rows(L, plan, inGrace).map((r) => r.state)).toEqual(["paid", "paid", "grace", "upcoming", "upcoming"]);
    const late = start + 2 * 604800 + 259200 + 1;
    expect(rows(L, plan, late).map((r) => r.state)).toEqual(["paid", "paid", "missed", "upcoming", "upcoming"]);
  });
  it("foreclosed and paid off", () => {
    expect(rows(L, { start, status: 4, paidCount: 1 }, start).map((r) => r.state)).toEqual(["paid", "paid", "missed", "void", "void"]);
    expect(rows(L, { start, status: 3, paidCount: 4 }, start).map((r) => r.state)).toEqual(["paid", "paid", "paid", "paid", "paid"]);
  });
  it("matches the old site row for row, positions included", () => {
    const cases: [number | null, number][] = [[null, start], [1, start + 604800 + 5], [2, start + 3 * 604800 + 259300]];
    for (const [paid, now] of cases) {
      const plan = paid == null ? null : { start, status: 2, paidCount: paid };
      const a = rows(L, plan, now, { 0: "0xaa" });
      const b = OLD.rows(L, plan, now, { 0: "0xaa" });
      expect(a).toEqual(b);
      expect(nowAt(L, plan, now)).toBe(OLD.nowAt(L, plan, now));
    }
  });
});

describe("refunds, signing budget, formatting", () => {
  it("restock is capped at what was paid", () => {
    expect(refundOf(L, 80_000_000n)).toEqual({ refund: 60_000_000n, restock: 20_000_000n, paid: 80_000_000n });
    expect(refundOf(L, 5_000_000n)).toEqual({ refund: 0n, restock: 5_000_000n, paid: 5_000_000n });
  });
  it("signing budget is min(240, interval − 45), never under 30", () => {
    expect(maxSigning(120)).toBe(75);
    expect(maxSigning(604800)).toBe(240);
    expect(maxSigning(60)).toBe(30);
  });
  it("formats money and plans", () => {
    expect(units(12_500_000n)).toBe("12.50");
    expect(units(1_234_567_891n)).toBe("1,234.567891");
    expect(parseUnits("12.5")).toBe(12_500_000n);
    expect(() => parseUnits("abc")).toThrow(/Enter an amount/);
    expect(duration(120)).toBe("2 min");
    expect(duration(604800)).toBe("1 week");
    expect(planSummary({ downBps: 2500, count: 3, interval: 604800 })).toBe("25% now, then 3 payments, one every 1 week");
  });
});

describe("smart-account batches", () => {
  const token = "0x456569838f1d43009A91ebA4263147Afd7233483" as const;
  const layby = "0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5" as const;
  const account = "0xAcC0000000000000000000000000000000001aB5" as const;
  const collector = "0xc8Fc6f37c6840e56B31c92Caf8893AC15471E9BB" as const;

  it("checkout approves allowance + price, checks out, and adds a per-plan payNext session", () => {
    const b = checkoutAccountBatch({ token, layby, account, id: 3n, start: 1000n, price: 90n, interval: 120, count: 3, allowance: 10n, collector, lastBefore: 1480 });
    expect(b.targets).toEqual([token, layby, account]);
    expect(decodeFunctionData({ abi: tokenAbi, data: b.datas[0] }).args).toEqual([layby, 100n]);
    expect(decodeFunctionData({ abi: laybyAbi, data: b.datas[1] })).toMatchObject({ functionName: "checkout", args: [3n, 1000n] });
    const add = decodeFunctionData({ abi: accountAbi, data: b.datas[2] });
    expect(add.functionName).toBe("addSession");
    expect(add.args![1]).toMatchObject({ target: layby, selector: PAY_NEXT_SELECTOR, planId: 3n, validAfter: 1120, validUntil: 1480, usesLeft: 3 });
  });

  it("pay now skips approve when the allowance covers it, else approves current + amount", () => {
    expect(payNowBatch({ token, layby, id: 2n, amount: 5n, allowance: 9n }).targets).toEqual([layby]);
    const b = payNowBatch({ token, layby, id: 2n, amount: 5n, allowance: 2n });
    expect(b.approve).toBe(7n);
    expect(b.targets).toEqual([token, layby]);
  });
});

describe("stopped plans", () => {
  it("marks unpaid open payments as stopped and leaves the rest", () => {
    const l = { price: 20_000_000n, downBps: 2500, count: 3, interval: 120, grace: 120 };
    const start = 1_000_000;
    // payment 1 paid, payment 2 in its window, payment 3 upcoming
    const rs = rows(l, { start, status: 2, paidCount: 1 }, start + 250);
    expect(rs.map((r) => r.state)).toEqual(["paid", "paid", "grace", "upcoming"]);
    const st = markStopped(rs);
    expect(st.map((r) => r.state)).toEqual(["paid", "paid", "stopped", "stopped"]);
    expect(st.map((r) => r.amount)).toEqual(rs.map((r) => r.amount));
    // a missed payment stays missed
    const late = rows(l, { start, status: 2, paidCount: 1 }, start + 400);
    expect(markStopped(late)[2].state).toBe("missed");
  });
});

describe("smart-account top-up default", () => {
  const U = (x: number) => BigInt(Math.round(x * 1e6));
  it("suggests 1 tUSD8 with no plan in mind, capped by the wallet", () => {
    expect(topUpDefault(U(50), null, 0n)).toBe(U(1));
    expect(topUpDefault(U(0.4), null, 0n)).toBe(U(0.4));
    expect(topUpDefault(0n, null, 0n)).toBe(0n);
  });
  it("suggests what a plan still needs in the account", () => {
    expect(topUpDefault(U(10), U(0.2), U(0.05))).toBe(U(0.15));
    expect(topUpDefault(U(10), U(0.2), U(0.5))).toBe(U(0.2)); // already enough: another plan's worth
    expect(topUpDefault(U(0.1), U(0.2), 0n)).toBe(U(0.1)); // never more than the wallet holds
  });
});

// Chain time and scan helpers, ported from tests/site/chaintime.test.js semantics.
import { describe, expect, it } from "vitest";
import { approveTarget, blockAtOrBefore, blockLowerBound, chunkRanges, createClock, planScanTime, pool } from "../src/lib/chaintime";

describe("chain time", () => {
  it("corrects a fast local clock to chain time", async () => {
    let local = 1_000_068_000; // ms, 68 s ahead of the chain
    const clock = createClock(async () => ({ number: 10n, timestamp: 1_000_000n }), { nowMs: () => local });
    expect(await clock.now()).toBe(1_000_000);
    local += 5_000;
    expect(clock.nowSync()).toBe(1_000_005);
  });

  it("resyncs after the interval, and shares one in-flight sync", async () => {
    let calls = 0;
    let local = 0;
    const clock = createClock(async () => {
      calls++;
      return { number: 1, timestamp: 100 };
    }, { nowMs: () => local, resyncMs: 60_000 });
    await Promise.all([clock.now(), clock.now()]);
    expect(calls).toBe(1);
    local = 30_000;
    await clock.now();
    expect(calls).toBe(1);
    local = 61_000;
    await clock.now();
    expect(calls).toBe(2);
  });

  it("uses the local clock before the first measurement", () => {
    const clock = createClock(async () => ({ number: 1, timestamp: 0 }), { nowMs: () => 42_000 });
    expect(clock.nowSync()).toBe(42);
  });
});

describe("approveTarget never shrinks an allowance", () => {
  it("skips when it already covers the need, else adds", () => {
    expect(approveTarget(100n, 50n)).toBeNull();
    expect(approveTarget(100n, 100n)).toBeNull();
    expect(approveTarget(30n, 50n)).toBe(80n);
    expect(approveTarget(0, "7")).toBe(7n);
  });
});

describe("log scanning", () => {
  it("chunks ranges at 1000 blocks inclusive", () => {
    expect(chunkRanges(1, 2500)).toEqual([[1, 1000], [1001, 2000], [2001, 2500]]);
    expect(chunkRanges(5, 5)).toEqual([[5, 5]]);
    expect(chunkRanges(6, 5)).toEqual([]);
  });

  it("finds the block at or before a time", async () => {
    // block n has timestamp 1000 + 2n (a 2 s chain, so the 1 block/s guess is off)
    const getBlock = async (n: number) => ({ number: n, timestamp: 1000 + 2 * n });
    const latest = { number: 5000, timestamp: 11000 };
    expect(await blockAtOrBefore(3001, latest, getBlock)).toBe(1000);
    expect(await blockAtOrBefore(3000, latest, getBlock)).toBe(1000);
    expect(await blockAtOrBefore(20000, latest, getBlock)).toBe(5000);
    expect(await blockAtOrBefore(500, latest, getBlock, 100)).toBe(100);
  });

  it("blockLowerBound returns a safe start block in a couple of reads", async () => {
    // exactly 1 block a second: the first guess is right
    let reads = 0;
    const one = async (n: number) => (reads++, { number: n, timestamp: 1_000_000 + n });
    expect(await blockLowerBound(1_080_000, { number: 100_000, timestamp: 1_100_000 }, one)).toBe(80_000);
    expect(reads).toBe(1);
    // blocks faster than 1/s: the guess overshoots, steps back once, still at or before ts
    reads = 0;
    const fast = async (n: number) => (reads++, { number: n, timestamp: 1_000_000 + Math.floor(n * 0.8) });
    const b = await blockLowerBound(1_060_000, { number: 100_000, timestamp: 1_080_000 }, fast);
    expect(1_000_000 + Math.floor(b * 0.8)).toBeLessThanOrEqual(1_060_000);
    expect(b).toBeGreaterThan(70_000);
    expect(reads).toBeLessThanOrEqual(3);
    // never below the floor, and the latest block when ts is in the future
    expect(await blockLowerBound(10, { number: 100_000, timestamp: 1_100_000 }, one, 5_000)).toBe(5_000);
    expect(await blockLowerBound(2_000_000, { number: 100_000, timestamp: 1_100_000 }, one)).toBe(100_000);
  });

  it("starts a plan scan a minute before the start slack", () => {
    expect(planScanTime(10_000)).toBe(10_000 - 300 - 60);
  });

  it("pool keeps order and caps concurrency", async () => {
    let live = 0;
    let peak = 0;
    const out = await pool([5, 1, 3, 2, 4], 2, async (x) => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, x));
      live--;
      return x * 10;
    });
    expect(out).toEqual([50, 10, 30, 20, 40]);
    expect(peak).toBe(2);
  });
});

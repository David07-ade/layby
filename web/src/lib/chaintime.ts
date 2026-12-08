// Chain time and log-scan helpers. Ported from site/lib/chaintime.js.
//
// The visitor's clock is never trusted (a machine used for this project ran 68 s fast). Chain time
// = local clock − skew, where skew = local − latest block timestamp, measured on first use and
// every minute. Aevum makes a block about every second, so the latest block is current.

export const RESYNC_MS = 60_000;
export const LOG_CHUNK = 1000; // the Aevum RPC refuses eth_getLogs ranges over 1000 blocks
export const START_SLACK = 300; // Layby.START_SLACK

export interface BlockLike {
  number: bigint | number;
  timestamp: bigint | number;
}

export interface Clock {
  skew: number | null;
  syncedAt: number | null;
  sync(): Promise<number>;
  now(): Promise<number>;
  nowSync(): number;
}

export function createClock(
  getLatest: () => Promise<BlockLike>,
  { nowMs = () => Date.now(), resyncMs = RESYNC_MS }: { nowMs?: () => number; resyncMs?: number } = {},
): Clock {
  let pending: Promise<number> | null = null;
  const c: Clock = {
    skew: null,
    syncedAt: null,
    async sync() {
      if (!pending) {
        pending = (async () => {
          const before = nowMs();
          const b = await getLatest();
          const after = nowMs();
          c.skew = (before + after) / 2000 - Number(b.timestamp);
          c.syncedAt = after;
          return c.skew;
        })().finally(() => {
          pending = null;
        });
      }
      return pending;
    },
    /** Chain time in whole seconds, re-measuring the skew when stale. */
    async now() {
      if (c.skew === null || nowMs() - (c.syncedAt ?? 0) >= resyncMs) await c.sync();
      return c.nowSync();
    },
    /** Chain time with the last measured skew (the local clock until the first measurement). */
    nowSync() {
      return Math.floor(nowMs() / 1000 - (c.skew || 0));
    },
  };
  return c;
}

/** How much to approve so an existing allowance is never shrunk: null = it already covers `need`. */
export function approveTarget(current: bigint | number | string, need: bigint | number | string): bigint | null {
  const cur = BigInt(current);
  const n = BigInt(need);
  return cur >= n ? null : cur + n;
}

/** [from, to] inclusive ranges of at most `size` blocks. */
export function chunkRanges(from: number, to: number, size = LOG_CHUNK): [number, number][] {
  const out: [number, number][] = [];
  for (let a = Number(from); a <= Number(to); a += size) out.push([a, Math.min(Number(to), a + size - 1)]);
  return out;
}

/** The highest block number whose timestamp is ≤ ts (or `floor` if none is). */
export async function blockAtOrBefore(
  ts: number,
  latest: BlockLike,
  getBlock: (n: number) => Promise<BlockLike>,
  floor = 0,
): Promise<number> {
  ts = Number(ts);
  floor = Number(floor);
  const top = Number(latest.number);
  if (Number(latest.timestamp) <= ts) return top;
  let hi = top;
  let lo = Math.max(floor, top - Math.ceil(Number(latest.timestamp) - ts));
  for (let step = 64; lo > floor; step *= 2) {
    const b = await getBlock(lo);
    if (Number(b.timestamp) <= ts) break;
    hi = lo;
    lo = Math.max(floor, lo - step);
  }
  if (lo === floor) {
    const b = await getBlock(floor);
    if (Number(b.timestamp) > ts) return floor;
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (Number((await getBlock(mid)).timestamp) <= ts) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * A block at or before `ts`, found cheaply: guess from about one block per second, then step back until the
 * guess is not later than ts. It needn't be the highest such block, only a safe place to start a log scan,
 * so it usually costs one or two block reads instead of a full binary search.
 */
export async function blockLowerBound(
  ts: number,
  latest: BlockLike,
  getBlock: (n: number) => Promise<BlockLike>,
  floor = 0,
): Promise<number> {
  ts = Number(ts);
  floor = Number(floor);
  const top = Number(latest.number);
  if (Number(latest.timestamp) <= ts) return top;
  let guess = Math.max(floor, top - Math.ceil(Number(latest.timestamp) - ts));
  for (let step = 600; guess > floor; step *= 2) {
    const b = await getBlock(guess);
    const over = Number(b.timestamp) - ts;
    if (over <= 0) return guess;
    // overshoot in seconds plus a margin, at least the doubling step
    guess = Math.max(floor, guess - Math.max(step, Math.ceil(over * 1.5)));
  }
  return floor;
}

/** First time worth scanning for a plan's events: PlanStarted can be up to START_SLACK before `start`. */
export const planScanTime = (start: number) => Number(start) - START_SLACK - 60;

/** Run async tasks with at most `limit` in flight; results keep input order. */
export async function pool<T, R>(items: T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

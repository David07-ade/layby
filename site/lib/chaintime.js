// Chain time and log-scan helpers. Works in Node (require) and the browser (window.LaybyChainTime).
//
// The visitor's clock is never trusted (a machine used for this project ran 68 s fast). Chain time
// = local clock − skew, where skew = local − latest block timestamp, measured on first use and
// every minute. Aevum makes a block about every second, so the latest block is current.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LaybyChainTime = factory();
})(this, function () {
  const RESYNC_MS = 60_000;
  const LOG_CHUNK = 1000; // the Aevum RPC refuses eth_getLogs ranges over 1000 blocks
  const START_SLACK = 300; // Layby.START_SLACK: a plan's start is within ±300 s of its checkout block

  /// getLatest() → {number, timestamp}. nowMs() → local ms.
  function createClock(getLatest, { nowMs = () => Date.now(), resyncMs = RESYNC_MS } = {}) {
    const c = {
      skew: null,
      syncedAt: null,
      pending: null,
      async sync() {
        if (!c.pending) {
          c.pending = (async () => {
            const before = nowMs();
            const b = await getLatest();
            const after = nowMs();
            c.skew = (before + after) / 2000 - Number(b.timestamp);
            c.syncedAt = after;
            return c.skew;
          })().finally(() => { c.pending = null; });
        }
        return c.pending;
      },
      /// Chain time in whole seconds, re-measuring the skew when stale.
      async now() {
        if (c.skew === null || nowMs() - c.syncedAt >= resyncMs) await c.sync();
        return c.nowSync();
      },
      /// Chain time with the last measured skew (the local clock until the first measurement).
      nowSync() {
        return Math.floor(nowMs() / 1000 - (c.skew || 0));
      },
    };
    return c;
  }

  /// How much to approve so an existing allowance is never shrunk: null = it already covers `need`.
  function approveTarget(current, need) {
    current = BigInt(current);
    need = BigInt(need);
    return current >= need ? null : current + need;
  }

  /// [from, to] inclusive ranges of at most `size` blocks.
  function chunkRanges(from, to, size = LOG_CHUNK) {
    const out = [];
    for (let a = Number(from); a <= Number(to); a += size) out.push([a, Math.min(Number(to), a + size - 1)]);
    return out;
  }

  /// The highest block number whose timestamp is ≤ ts (or `floor` if none is). Starts from a
  /// guess of ~1 block per second back from `latest`, then binary-searches with getBlock(n).
  async function blockAtOrBefore(ts, latest, getBlock, floor = 0) {
    ts = Number(ts);
    floor = Number(floor);
    const top = Number(latest.number);
    if (Number(latest.timestamp) <= ts) return top;
    let hi = top; // invariant: block hi has timestamp > ts
    let lo = Math.max(floor, top - Math.ceil(Number(latest.timestamp) - ts));
    // widen the guess downwards until block lo is at or before ts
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

  /// First block worth scanning for a plan's events: its PlanStarted block can be up to
  /// START_SLACK before `start`, so search a minute before that.
  function planScanTime(start) {
    return Number(start) - START_SLACK - 60;
  }

  /// Run async tasks with at most `limit` in flight; results keep input order.
  async function pool(items, limit, fn) {
    const out = new Array(items.length);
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

  return { createClock, approveTarget, chunkRanges, blockAtOrBefore, planScanTime, pool, RESYNC_MS, LOG_CHUNK, START_SLACK };
});

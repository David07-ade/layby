// Chain time. The local clock is never trusted: the operator's machine was measured ~68 s fast.
// skew = localNow − latestBlock.timestamp, measured at startup and every RESYNC_MS; then
// chainNow = localNow − skew. Aevum makes a block about every second, so the latest block's
// timestamp is chain time to within a second or two.

const RESYNC_MS = 60_000;
const WARN_SKEW_S = 30;

/**
 * @param provider ethers provider (getBlock("latest"))
 * @param opts.nowMs local clock in ms (injectable for tests)
 * @param opts.resyncMs how often to re-measure the skew
 * @param opts.onSync called with {skew, block, warn} after every measurement
 */
function createChainClock(provider, { nowMs = () => Date.now(), resyncMs = RESYNC_MS, onSync } = {}) {
  const clock = {
    skew: null, // seconds; local − chain
    syncedAt: null, // local ms
    async sync() {
      const before = nowMs();
      const b = await provider.getBlock("latest");
      const after = nowMs();
      const local = (before + after) / 2000;
      clock.skew = local - Number(b.timestamp);
      clock.syncedAt = after;
      if (onSync) onSync({ skew: Math.round(clock.skew * 10) / 10, block: Number(b.number), warn: Math.abs(clock.skew) > WARN_SKEW_S });
      return clock.skew;
    },
    /** Chain time in whole seconds (floor). Re-measures the skew when it is stale. */
    async now() {
      if (clock.skew === null || nowMs() - clock.syncedAt >= resyncMs) await clock.sync();
      return Math.floor(nowMs() / 1000 - clock.skew);
    },
  };
  return clock;
}

module.exports = { createChainClock, RESYNC_MS, WARN_SKEW_S };

// Exponential backoff with jitter for flaky RPC calls. Contract reverts are not retried.
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// CALL_EXCEPTION is what ethers raises for reverts on a JSON-RPC provider; some providers (e.g.
// Hardhat in-process) only say so in the message.
function isRevert(e) {
  if (!e) return false;
  if (e.code === "CALL_EXCEPTION" || e.code === "INSUFFICIENT_FUNDS") return true;
  return /\brevert(ed)?\b/i.test(String(e.message || ""));
}

async function withRetry(fn, { tries = 4, baseMs = 1500, rand = Math.random, sleep = defaultSleep } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn(i);
    } catch (e) {
      last = e;
      if (isRevert(e) || i === tries - 1) throw e;
      // delay in [0.5, 1.5) × base × 2^i
      await sleep(Math.round(baseMs * 2 ** i * (0.5 + rand())));
    }
  }
  throw last;
}

module.exports = { withRetry, isRevert };

// Pending-transaction bookkeeping for the collector (pure helpers + a tiny nonce tracker).
// One entry per plan id: {kind, k, nonce, hashes[], sentAt, gasPrice, req{to,data,gasLimit}, userOpHash?}.
// Entries are persisted in collector/.state.json, so BigInts are stored as decimal strings.

const REPLACE_AFTER_MS = 90_000;
const BUMP_NUM = 125n; // +25% per replacement
const BUMP_DEN = 100n;

/**
 * What to do with a pending entry this tick.
 * @param entry pending entry
 * @param receipt the receipt of any of its hashes, or null
 * @param nowMs wall clock in ms
 * @param confirmedNonce the collector's mined tx count ('latest')
 * @returns 'mined' | 'reverted' | 'dropped' | 'replace' | 'wait'
 */
function pendingAction(entry, receipt, nowMs, confirmedNonce, { replaceAfterMs = REPLACE_AFTER_MS } = {}) {
  if (receipt) return Number(receipt.status) === 1 ? "mined" : "reverted";
  // The nonce was used, but by none of our hashes (e.g. a receipt not yet indexed, or replaced elsewhere).
  if (confirmedNonce !== undefined && confirmedNonce !== null && BigInt(confirmedNonce) > BigInt(entry.nonce)) return "dropped";
  if (nowMs - Number(entry.sentAt) >= replaceAfterMs) return "replace";
  return "wait";
}

/** Replacement gas price: +25% over the last one, and never below the current network price. */
function bumpGasPrice(previous, current = 0n) {
  const prev = BigInt(previous);
  let next = (prev * BUMP_NUM + BUMP_DEN - 1n) / BUMP_DEN; // round up
  if (next <= prev) next = prev + 1n;
  const cur = BigInt(current);
  return next > cur ? next : cur;
}

function newEntry({ kind, k, nonce, hash, gasPrice, req, userOpHash, nowMs }) {
  return {
    kind,
    k: Number(k),
    nonce: Number(nonce),
    hash,
    hashes: [hash],
    sentAt: nowMs,
    gasPrice: String(gasPrice),
    req: { to: req.to, data: req.data, gasLimit: String(req.gasLimit) },
    ...(userOpHash ? { userOpHash } : {}),
  };
}

function replacedEntry(entry, { hash, gasPrice, nowMs }) {
  return { ...entry, hash, hashes: [...entry.hashes, hash], sentAt: nowMs, gasPrice: String(gasPrice), replaced: (entry.replaced || 0) + 1 };
}

/** Highest nonce among persisted pending entries + 1 (0 if none). */
function nextAfterPending(pending) {
  let n = 0;
  for (const e of Object.values(pending || {})) if (e && Number.isFinite(Number(e.nonce))) n = Math.max(n, Number(e.nonce) + 1);
  return n;
}

/**
 * Explicit nonce management: sync once from max(the node's 'pending' count, highest persisted
 * pending nonce + 1), then increment locally. The second term covers a restart while our own
 * txs are still unknown to the node (e.g. it dropped them from its pool).
 */
class NonceTracker {
  constructor() {
    this.next = null;
  }
  async take(provider, address, pending) {
    if (this.next === null) {
      const fromNode = Number(await provider.getTransactionCount(address, "pending"));
      this.next = Math.max(fromNode, nextAfterPending(pending));
    }
    return this.next++;
  }
  /** After a send fails, the local count may be wrong: resync from the chain next time. */
  reset() {
    this.next = null;
  }
}

module.exports = { pendingAction, bumpGasPrice, newEntry, replacedEntry, NonceTracker, nextAfterPending, REPLACE_AFTER_MS };

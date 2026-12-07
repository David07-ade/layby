// Pure decision logic: what the collector should do for one plan right now.
// Aevum can go a minute or more between blocks, so time comes in two parts:
//   block: latest block timestamp (what a simulation sees)
//   wall:  the collector's clock (≈ the timestamp a tx sent now will be mined at)
// "Due" is judged by the block; if the chain is idle and the wall clock is STALE_S past a
// boundary, we act anyway because our own tx mines a fresh block. Nothing but foreclose is
// ever sent once validBefore has passed by either clock.

const STALE_S = 10;
const Mode = { Auth: 0, Pull: 1 };

function times(now) {
  if (typeof now === "number" || typeof now === "bigint") return { block: Number(now), wall: Number(now) };
  return { block: Number(now.block), wall: Number(now.wall ?? now.block) };
}

/**
 * @param plan {buyer, mode, start}
 * @param nextDue {k, amount, validAfter, validBefore} (all zeros once settled)
 * @param now number | {block, wall}
 * @param isSessionAccount buyer is a LaybyAccount with a live session for the collector key
 * @returns {{type: 'collect'|'userop'|'foreclose'|'wait', at?: number}}
 */
function decide(plan, nextDue, now, isSessionAccount) {
  const va = Number(nextDue.validAfter);
  const vb = Number(nextDue.validBefore);
  if (vb === 0) return { type: "wait" }; // settled or not active
  const { block, wall } = times(now);

  // Window closed: foreclose (by block, or by wall clock once the chain has been idle a while).
  if (block >= vb || wall >= vb + STALE_S) return { type: "foreclose" };
  // Closed by the wall clock but no block yet: a collect would mine too late. Wait to foreclose.
  if (wall >= vb) return { type: "wait", at: vb + STALE_S };

  // collect needs block.timestamp > validAfter.
  const open = block > va || wall >= va + STALE_S;
  if (!open) return { type: "wait", at: va };

  if (Number(plan.mode) === Mode.Auth) return { type: "collect" };
  if (isSessionAccount) return { type: "userop" };
  return { type: "wait", at: vb }; // pull mode, buyer pays themselves; foreclose if they don't
}

/** Is session `s` (from LaybyAccount.sessions(key)) usable for payNext(id) on `layby` at `now`? */
function sessionLive(s, { layby, selector, id, now }) {
  if (!s) return false;
  if (String(s.target).toLowerCase() !== String(layby).toLowerCase()) return false;
  if (selector && String(s.selector).toLowerCase() !== String(selector).toLowerCase()) return false;
  if (BigInt(s.planId) !== BigInt(id)) return false;
  if (BigInt(s.usesLeft) === 0n) return false;
  const t = BigInt(Math.floor(Number(now)));
  if (BigInt(s.validUntil) !== 0n && BigInt(s.validUntil) <= t) return false;
  if (BigInt(s.validAfter) > t) return false;
  return true;
}

module.exports = { decide, sessionLive, STALE_S, Mode };

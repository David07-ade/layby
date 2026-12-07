// Pure decision logic: what the collector should do for one plan right now.
// `now` is CHAIN time (see clock.js: local clock minus measured skew), never the raw local clock.
// Aevum makes a block about every second, so a tx sent now is mined within a few seconds of `now`.
//   collect / userop: only while validAfter < now < validBefore − CLOSE_MARGIN_S, so a tx never
//                     lands after the window has closed;
//   foreclose:        once now ≥ validBefore.
// Every send is simulated first (act.js), so a boundary misjudged by a second costs no gas.

const CLOSE_MARGIN_S = 5;
const Mode = { Auth: 0, Pull: 1 };

/**
 * @param plan {buyer, mode, start}
 * @param nextDue {k, amount, validAfter, validBefore} (all zeros once settled)
 * @param now chain time in seconds
 * @param isSessionAccount buyer is a LaybyAccount with a live session for (collector key, this plan)
 * @returns {{type: 'collect'|'userop'|'foreclose'|'wait', at?: number}}
 */
function decide(plan, nextDue, now, isSessionAccount) {
  const va = Number(nextDue.validAfter);
  const vb = Number(nextDue.validBefore);
  if (vb === 0) return { type: "wait" }; // settled or not active
  const t = Number(now);

  if (t >= vb) return { type: "foreclose" };
  // Too close to validBefore: a collect could be mined after the window closes. Wait to foreclose.
  if (t >= vb - CLOSE_MARGIN_S) return { type: "wait", at: vb };
  // collect needs block.timestamp > validAfter.
  if (t <= va) return { type: "wait", at: va };

  if (Number(plan.mode) === Mode.Auth) return { type: "collect" };
  if (isSessionAccount) return { type: "userop" };
  return { type: "wait", at: vb }; // pull mode, buyer pays themselves; foreclose if they don't
}

/** Is session `s` (from LaybyAccount.sessions(key, id)) usable for payNext(id) on `layby` at `now`? */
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

module.exports = { decide, sessionLive, CLOSE_MARGIN_S, Mode };

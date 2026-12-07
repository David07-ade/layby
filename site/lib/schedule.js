// Builds a plan's payment schedule from a listing and (optionally) its plan.
// Mirrors Layby.amountOf / windowOf. Works in Node (require) and the browser (window.LaybySchedule).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LaybySchedule = factory();
})(this, function () {
  const STATUS = ["None", "Listed", "Active", "PaidOff", "Foreclosed", "Cancelled", "Delisted"];

  function amountOf(l, k) {
    const price = BigInt(l.price);
    const count = BigInt(l.count);
    const down = (price * BigInt(l.downBps)) / 10000n;
    if (k === 0) return down;
    const each = (price - down) / count;
    return BigInt(k) === count ? each + ((price - down) - each * count) : each;
  }

  function windowOf(l, k, start) {
    start = Number(start);
    if (k === 0) return [0, start + 3600];
    const after = start + k * Number(l.interval);
    return [after, after + Number(l.grace)];
  }

  /// rows(listing, plan|null, now, txByK) → [{ k, amount, validAfter, validBefore, state, tx, at }]
  /// state: "now" (preview down payment), "paid", "upcoming", "grace", "missed", "void" (never charged).
  function rows(l, plan, now, txByK) {
    txByK = txByK || {};
    const count = Number(l.count);
    const start = plan && Number(plan.start) ? Number(plan.start) : Number(now);
    const status = plan ? STATUS[Number(plan.status)] : "Listed";
    const started = !["None", "Listed", "Delisted"].includes(status);
    const paidCount = plan ? Number(plan.paidCount) : 0;
    const lastAfter = windowOf(l, count, start)[0];
    const span = Math.max(1, lastAfter - start);
    const out = [];
    for (let k = 0; k <= count; k++) {
      const [validAfter, validBefore] = windowOf(l, k, start);
      let state;
      if (!started) state = k === 0 ? "now" : "upcoming";
      else if (k === 0 || k <= paidCount || status === "PaidOff") state = "paid";
      else if (status === "Active") {
        if (now < validAfter) state = "upcoming";
        else if (now < validBefore) state = "grace";
        else state = "missed";
      } else if (status === "Foreclosed" && k === paidCount + 1) state = "missed";
      else state = "void";
      out.push({
        k, amount: amountOf(l, k), validAfter, validBefore, state,
        tx: txByK[k] || null,
        at: k === 0 ? 0 : (validAfter - start) / span,
      });
    }
    return out;
  }

  /// Where "now" sits along the timeline, 0..1.
  function nowAt(l, plan, now) {
    if (!plan || !Number(plan.start)) return 0;
    const start = Number(plan.start);
    const span = Math.max(1, windowOf(l, Number(l.count), start)[0] - start);
    return Math.min(1, Math.max(0, (Number(now) - start) / span));
  }

  /// Seconds a wallet checkout may spend signing before the schedule must restart. The contract needs
  /// |start - block time| <= 300 and start + interval > block time; 45 s is left for the tx to be included.
  const maxSigning = (interval) => Math.max(30, Math.min(240, Number(interval) - 45));

  return { STATUS, amountOf, windowOf, rows, nowAt, maxSigning };
});

// Formatting helpers. Works in Node (require) and the browser (window.LaybyFormat).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LaybyFormat = factory();
})(this, function () {
  const STATUS = ["None", "Listed", "Active", "PaidOff", "Foreclosed", "Cancelled", "Delisted"];
  const STATUS_LABEL = {
    None: "Not listed", Listed: "For sale", Active: "Paying", PaidOff: "Paid off",
    Foreclosed: "Ended, missed payment", Cancelled: "Cancelled", Delisted: "Withdrawn",
  };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /// 12500000n → "12.50" (6 decimals). Always 2 decimals, more only when needed.
  function units(v, decimals = 6) {
    let n = BigInt(v);
    const neg = n < 0n;
    if (neg) n = -n;
    const base = 10n ** BigInt(decimals);
    const whole = (n / base).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    let frac = (n % base).toString().padStart(decimals, "0").replace(/0+$/, "");
    if (frac.length < 2) frac = frac.padEnd(2, "0");
    return (neg ? "-" : "") + whole + "." + frac;
  }

  /// "12.5" → 12500000n. Throws a plain error on bad input.
  function parseUnits(s, decimals = 6) {
    const t = String(s).trim().replace(/,/g, "");
    if (!/^\d+(\.\d+)?$/.test(t)) throw Object.assign(new Error("Enter an amount like 25 or 12.50."), { plain: true });
    const [w, f = ""] = t.split(".");
    if (f.length > decimals) throw Object.assign(new Error(`Use at most ${decimals} decimal places.`), { plain: true });
    return BigInt(w) * 10n ** BigInt(decimals) + BigInt(f.padEnd(decimals, "0") || "0");
  }

  const pad = (n) => String(n).padStart(2, "0");
  /// Unix seconds → "14 Dec 14:05" in local time.
  function when(sec) {
    const d = new Date(Number(sec) * 1000);
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  /// 60 → "1 min", 3600 → "1 hour", 604800 → "1 week".
  function duration(sec) {
    sec = Number(sec);
    const units_ = [[604800, "week"], [86400, "day"], [3600, "hour"], [60, "min"], [1, "sec"]];
    for (const [size, name] of units_) {
      if (sec >= size && sec % size === 0) {
        const n = sec / size;
        return `${n} ${name}${n > 1 && name !== "min" && name !== "sec" ? "s" : ""}`;
      }
    }
    if (sec >= 60) return `${Math.round(sec / 60)} min`;
    return `${sec} sec`;
  }

  /// Seconds from now → "in 3 min", "2 hours ago".
  function relative(sec, now) {
    const diff = Number(sec) - Number(now);
    const a = Math.abs(diff);
    let s;
    if (a < 45) s = "a few seconds";
    else if (a < 3600) s = `${Math.round(a / 60)} min`;
    else if (a < 86400) { const h = Math.round(a / 3600); s = `${h} hour${h > 1 ? "s" : ""}`; }
    else { const d = Math.round(a / 86400); s = `${d} day${d > 1 ? "s" : ""}`; }
    return diff >= 0 ? `in ${s}` : `${s} ago`;
  }

  /// "25% now, then 3 payments, one every 1 week"
  function planSummary(l) {
    const down = Number(l.downBps) / 100;
    const count = Number(l.count);
    const head = down > 0 ? `${trimPct(down)}% now, then ` : "Nothing now, then ";
    return `${head}${count} payment${count > 1 ? "s" : ""}, one every ${duration(l.interval)}`;
  }
  const trimPct = (p) => (Number.isInteger(p) ? String(p) : p.toFixed(2).replace(/0+$/, ""));
  const pct = (bps) => trimPct(Number(bps) / 100) + "%";

  const short = (a) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "");
  const statusName = (i) => STATUS[Number(i)] || "None";
  const statusLabel = (i) => STATUS_LABEL[statusName(i)];

  return { STATUS, units, parseUnits, when, duration, relative, planSummary, pct, short, statusName, statusLabel };
});

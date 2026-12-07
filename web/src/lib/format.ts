// Formatting helpers. Ported from site/lib/format.js.
import { STATUS, type StatusName } from "./schedule";
import { plain } from "./errors";

const STATUS_LABEL: Record<StatusName, string> = {
  None: "Not listed",
  Listed: "For sale",
  Active: "Paying",
  PaidOff: "Paid off",
  Foreclosed: "Ended, missed payment",
  Cancelled: "Cancelled",
  Delisted: "Withdrawn",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 12500000n → "12.50" (6 decimals). Always 2 decimals, more only when needed. */
export function units(v: bigint | number | string, decimals = 6): string {
  let n = BigInt(v);
  const neg = n < 0n;
  if (neg) n = -n;
  const base = 10n ** BigInt(decimals);
  const whole = (n / base).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  let frac = (n % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  if (frac.length < 2) frac = frac.padEnd(2, "0");
  return (neg ? "-" : "") + whole + "." + frac;
}

/** Like units() but trimmed to at most `max` decimals (for gas balances). */
export function unitsShort(v: bigint, decimals: number, max = 4): string {
  const s = units(v, decimals);
  const [w, f] = s.split(".");
  return w + "." + f.slice(0, max).padEnd(2, "0");
}

/** "12.5" → 12500000n. Throws a plain error on bad input. */
export function parseUnits(s: string, decimals = 6): bigint {
  const t = String(s).trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(t)) throw plain("Enter an amount like 25 or 12.50.");
  const [w, f = ""] = t.split(".");
  if (f.length > decimals) throw plain(`Use at most ${decimals} decimal places.`);
  return BigInt(w) * 10n ** BigInt(decimals) + BigInt(f.padEnd(decimals, "0") || "0");
}

export const tok = (v: bigint | number | string) => `${units(v)} tUSD8`;

const pad = (n: number) => String(n).padStart(2, "0");
/** Unix seconds → "14 Dec 14:05" in local time. */
export function when(sec: number): string {
  const d = new Date(Number(sec) * 1000);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 60 → "1 min", 3600 → "1 hour", 604800 → "1 week". */
export function duration(sec: number): string {
  sec = Number(sec);
  const list: [number, string][] = [[604800, "week"], [86400, "day"], [3600, "hour"], [60, "min"], [1, "sec"]];
  for (const [size, name] of list) {
    if (sec >= size && sec % size === 0) {
      const n = sec / size;
      return `${n} ${name}${n > 1 && name !== "min" && name !== "sec" ? "s" : ""}`;
    }
  }
  if (sec >= 60) return `${Math.round(sec / 60)} min`;
  return `${sec} sec`;
}

/** Seconds from now → "in 3 min", "2 hours ago". */
export function relative(sec: number, now: number): string {
  const diff = Number(sec) - Number(now);
  const a = Math.abs(diff);
  let s: string;
  if (a < 45) s = "a few seconds";
  else if (a < 3600) s = `${Math.round(a / 60)} min`;
  else if (a < 86400) {
    const h = Math.round(a / 3600);
    s = `${h} hour${h > 1 ? "s" : ""}`;
  } else {
    const d = Math.round(a / 86400);
    s = `${d} day${d > 1 ? "s" : ""}`;
  }
  return diff >= 0 ? `in ${s}` : `${s} ago`;
}

/** Countdown text: "2d 4h", "3h 12m", "4m 05s". */
export function countdown(sec: number): string {
  sec = Math.max(0, Math.floor(sec));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${pad(m)}m`;
  return `${m}m ${pad(s)}s`;
}

const trimPct = (p: number) => (Number.isInteger(p) ? String(p) : p.toFixed(2).replace(/0+$/, ""));
export const pct = (bps: number) => trimPct(Number(bps) / 100) + "%";

/** "25% now, then 3 payments, one every 1 week" */
export function planSummary(l: { downBps: number; count: number; interval: number }): string {
  const down = Number(l.downBps) / 100;
  const count = Number(l.count);
  const head = down > 0 ? `${trimPct(down)}% now, then ` : "Nothing now, then ";
  return `${head}${count} payment${count > 1 ? "s" : ""}, one every ${duration(l.interval)}`;
}

export const short = (a?: string | null) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "");
export const statusName = (i: number): StatusName => STATUS[Number(i)] || "None";
export const statusLabel = (i: number) => STATUS_LABEL[statusName(i)];
export const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

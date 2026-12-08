// A plan's payment schedule from a listing and (optionally) its plan. Mirrors Layby.amountOf / windowOf.
// Ported from site/lib/schedule.js.

export const STATUS = ["None", "Listed", "Active", "PaidOff", "Foreclosed", "Cancelled", "Delisted"] as const;
export type StatusName = (typeof STATUS)[number];

export interface Listing {
  merchant: string;
  nft: string;
  tokenId: bigint;
  price: bigint;
  downBps: number;
  count: number;
  interval: number;
  grace: number;
  restockBps: number;
}

export interface Plan {
  buyer: string;
  mode: number; // 0 = signed authorisations (wallet), 1 = pull (smart account)
  status: number;
  start: number;
  paidCount: number;
  paid: bigint;
}

export type RowState = "now" | "paid" | "upcoming" | "grace" | "missed" | "void" | "stopped";

export interface Row {
  k: number;
  amount: bigint;
  validAfter: number;
  validBefore: number;
  state: RowState;
  tx: string | null;
  /** position along the timeline, 0..1 */
  at: number;
}

type ScheduleListing = Pick<Listing, "price" | "downBps" | "count" | "interval" | "grace">;

export const DOWN_WINDOW = 3600;

export function amountOf(l: Pick<Listing, "price" | "downBps" | "count">, k: number): bigint {
  const price = BigInt(l.price);
  const count = BigInt(l.count);
  const down = (price * BigInt(l.downBps)) / 10000n;
  if (k === 0) return down;
  const each = (price - down) / count;
  return BigInt(k) === count ? each + (price - down - each * count) : each;
}

export function windowOf(l: Pick<Listing, "interval" | "grace">, k: number, start: number): [number, number] {
  start = Number(start);
  if (k === 0) return [0, start + DOWN_WINDOW];
  const after = start + k * Number(l.interval);
  return [after, after + Number(l.grace)];
}

/** rows(listing, plan|null, now, txByK): one row per payment, k = 0 is the down payment. */
export function rows(
  l: ScheduleListing,
  plan: Pick<Plan, "start" | "status" | "paidCount"> | null,
  now: number,
  txByK: Record<number, string> = {},
): Row[] {
  const count = Number(l.count);
  const start = plan && Number(plan.start) ? Number(plan.start) : Number(now);
  const status = plan ? STATUS[Number(plan.status)] : "Listed";
  const started = !["None", "Listed", "Delisted"].includes(status);
  const paidCount = plan ? Number(plan.paidCount) : 0;
  const lastAfter = windowOf(l, count, start)[0];
  const span = Math.max(1, lastAfter - start);
  const out: Row[] = [];
  for (let k = 0; k <= count; k++) {
    const [validAfter, validBefore] = windowOf(l, k, start);
    let state: RowState;
    if (!started) state = k === 0 ? "now" : "upcoming";
    else if (k === 0 || k <= paidCount || status === "PaidOff") state = "paid";
    else if (status === "Active") {
      if (now < validAfter) state = "upcoming";
      else if (now < validBefore) state = "grace";
      else state = "missed";
    } else if (status === "Foreclosed" && k === paidCount + 1) state = "missed";
    else state = "void";
    out.push({
      k,
      amount: amountOf(l, k),
      validAfter,
      validBefore,
      state,
      tx: txByK[k] || null,
      at: k === 0 ? 0 : (validAfter - start) / span,
    });
  }
  return out;
}

/**
 * After "Stop future payments" (every remaining authorisation cancelled on the token), unpaid payments whose
 * window hasn't closed can no longer be collected: show them as stopped. Paid, missed and void rows keep
 * their state. The buyer can still pay the next one by hand until its window closes.
 */
export function markStopped(rs: Row[]): Row[] {
  return rs.map((r) => (r.state === "upcoming" || r.state === "grace" ? { ...r, state: "stopped" as const } : r));
}

/** Where "now" sits along the timeline, 0..1. */
export function nowAt(l: Pick<Listing, "count" | "interval" | "grace">, plan: Pick<Plan, "start"> | null, now: number): number {
  if (!plan || !Number(plan.start)) return 0;
  const start = Number(plan.start);
  const span = Math.max(1, windowOf(l, Number(l.count), start)[0] - start);
  return Math.min(1, Math.max(0, (Number(now) - start) / span));
}

/**
 * Seconds a wallet checkout may spend signing before the schedule must restart. The contract needs
 * |start - block time| <= 300 and start + interval > block time; 45 s is left for the tx to be included.
 */
export const maxSigning = (interval: number) => Math.max(30, Math.min(240, Number(interval) - 45));

/** Layby._unwind: restock = min(price × restockBps / 10000, paid); the buyer gets the rest back. */
export function refundOf(l: Pick<Listing, "price" | "restockBps">, paid: bigint) {
  const full = (BigInt(l.price) * BigInt(l.restockBps)) / 10000n;
  const restock = full < paid ? full : paid;
  return { refund: paid - restock, restock, paid };
}

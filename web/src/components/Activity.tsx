import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { Item, PlanEvent } from "../lib/api/types";
import { units, when, short, same } from "../lib/format";
import { Segmented, TxLink, Empty, Skeleton } from "./ui";

type Filter = "all" | "collected" | "missed" | "refunds" | "cancelled";

const DOT: Record<PlanEvent["name"], string> = {
  PlanStarted: "bg-sea",
  Paid: "bg-mint",
  PaidOff: "bg-ink",
  Foreclosed: "bg-brick",
  Cancelled: "bg-line/40",
};

export function describe(e: PlanEvent, it?: Item): string {
  const n = it?.listing.count ?? 0;
  const byBuyer = it ? same(e.by, it.plan.buyer) : false;
  switch (e.name) {
    case "PlanStarted":
      return `Plan started, paying ${e.mode === 1 ? "from a smart account" : "with signed payments"}`;
    case "Paid":
      return e.k === 0 ? "Down payment taken" : `Payment ${e.k}${n ? ` of ${n}` : ""} ${byBuyer ? (it?.plan.mode === 1 ? "paid from the smart account" : "paid by the buyer") : `collected by ${short(e.by)}`}`;
    case "PaidOff":
      return "Paid off, item released to the buyer";
    case "Foreclosed":
      return `Ended after a missed payment: ${units(e.refund ?? 0n)} refunded, ${units(e.restock ?? 0n)} restock fee`;
    case "Cancelled":
      return `Cancelled: ${units(e.refund ?? 0n)} refunded, ${units(e.restock ?? 0n)} restock fee`;
  }
}

const match = (f: Filter, e: PlanEvent) =>
  f === "all" ||
  (f === "collected" && e.name === "Paid") ||
  (f === "missed" && e.name === "Foreclosed") ||
  (f === "refunds" && (e.name === "Foreclosed" || e.name === "Cancelled") && (e.refund ?? 0n) > 0n) ||
  (f === "cancelled" && e.name === "Cancelled");

/** Filterable, searchable history across plans (dashboard) or for one plan (plan page). */
export function Activity({ events, items, loading, showPlan = true }: { events: PlanEvent[]; items: Map<number, Item>; loading?: boolean; showPlan?: boolean }) {
  const [f, setF] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, collected: 0, missed: 0, refunds: 0, cancelled: 0 };
    for (const e of events) for (const k of Object.keys(c) as Filter[]) if (match(k, e)) c[k]++;
    return c;
  }, [events]);
  const shown = events.filter((e) => {
    if (!match(f, e)) return false;
    if (!q.trim()) return true;
    const s = q.trim().toLowerCase();
    const it = items.get(e.id);
    return (it?.meta.name.toLowerCase().includes(s) ?? false) || e.tx.toLowerCase().includes(s) || String(e.id) === s.replace(/^#/, "") || describe(e, it).toLowerCase().includes(s);
  });

  return (
    <div>
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Segmented<Filter>
          label="Filter activity"
          value={f}
          onChange={setF}
          options={[
            { v: "all", t: "All", n: counts.all },
            { v: "collected", t: "Collected", n: counts.collected },
            { v: "missed", t: "Missed", n: counts.missed },
            { v: "refunds", t: "Refunds", n: counts.refunds },
            { v: "cancelled", t: "Cancelled", n: counts.cancelled },
          ]}
        />
        <label className="relative block md:w-64">
          <span className="sr-only">Search activity</span>
          <svg viewBox="0 0 20 20" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-soft" aria-hidden>
            <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M13 13l4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <input className="field !min-h-[40px] pl-9 text-sm" placeholder="Search by item or transaction" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <div className="mt-4">
        {loading && !events.length ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        ) : !shown.length ? (
          <Empty title={events.length ? "Nothing matches" : "No activity yet"}>{events.length ? "Try another filter or clear the search." : "Payments, refunds and payoffs appear here as they happen onchain."}</Empty>
        ) : (
          <ul className="divide-y divide-line/10 rounded-lg border border-line/10 bg-surface">
            {(all ? shown : shown.slice(0, 8)).map((e) => {
              const it = items.get(e.id);
              const amt = e.amount ?? (e.name === "Foreclosed" || e.name === "Cancelled" ? e.refund : null);
              return (
                <li key={e.tx + e.name + (e.k ?? "")} className="flex items-start gap-3 px-4 py-3">
                  <span className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[e.name]}`} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold leading-snug">{describe(e, it)}</p>
                    <p className="mt-0.5 text-sm text-soft">
                      {showPlan && (
                        <>
                          <Link className="link" to={`/plan/${e.id}`}>
                            {it?.meta.name || `Plan ${e.id}`}
                          </Link>
                          {", "}
                        </>
                      )}
                      {e.time ? when(e.time) : "pending"}
                      {", "}
                      <TxLink h={e.tx} />
                    </p>
                  </div>
                  {amt != null && amt > 0n && (
                    <p className={`shrink-0 font-display font-semibold ${e.name === "Paid" ? "" : "text-sea"}`}>
                      {e.name === "Paid" ? "" : "+"}
                      {units(amt)}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {shown.length > 8 && (
          <button className="btn-quiet btn-sm mt-3" onClick={() => setAll((v) => !v)}>
            {all ? "Show fewer" : `Show all ${shown.length}`}
          </button>
        )}
      </div>
    </div>
  );
}

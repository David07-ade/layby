import { Link } from "react-router-dom";
import type { Item } from "../lib/api/types";
import { rows, nowAt, amountOf } from "../lib/schedule";
import { planSummary, when, relative, statusName, units } from "../lib/format";
import { MiniRail } from "./Rail";
import { Money, StatusChip } from "./ui";

/** A small glyph per kind of item: drawn, not stock imagery. */
export function KindGlyph({ kind, className = "h-6 w-6" }: { kind: string; className?: string }) {
  const k = kind.toLowerCase();
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  let path;
  if (k.includes("licence") || k.includes("license") || k.includes("software"))
    path = (
      <>
        <circle cx="8" cy="12" r="4" {...p} />
        <path d="M12 12h9M18 12v3M21 12v2" {...p} />
      </>
    );
  else if (k.includes("course") || k.includes("seat"))
    path = (
      <>
        <path d="M2 9l10-5 10 5-10 5z" {...p} />
        <path d="M6 11v5c3 2 9 2 12 0v-5" {...p} />
      </>
    );
  else if (k.includes("game"))
    path = (
      <>
        <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" {...p} />
        <path d="M12 8l3.5 2v4L12 16l-3.5-2v-4z" {...p} />
      </>
    );
  else if (k.includes("download") || k.includes("sample"))
    path = (
      <>
        <path d="M12 3v12M7 10l5 5 5-5" {...p} />
        <path d="M4 17v3h16v-3" {...p} />
      </>
    );
  else
    path = (
      <>
        <path d="M3 7h18v3a2 2 0 000 4v3H3v-3a2 2 0 000-4z" {...p} />
        <path d="M14 7v10" {...p} strokeDasharray="2 2.5" />
      </>
    );
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      {path}
    </svg>
  );
}

const TONES = ["from-mint/45 to-sea/10", "from-sea/25 to-mint/20", "from-mint/30 to-bg", "from-sea/15 to-mint/40"];

export function ItemCard({ it, now, to }: { it: Item; now: number; to?: string }) {
  const l = it.listing;
  const rs = rows(l, null, now);
  const tone = TONES[it.id % TONES.length];
  return (
    <Link to={to || `/item/${it.id}`} className="card group flex h-full flex-col overflow-hidden transition-transform duration-200 hover:-translate-y-0.5 focus-visible:-translate-y-0.5">
      <div className={`relative flex h-28 items-end justify-between bg-gradient-to-br ${tone} px-5 pb-4`}>
        <span className="grid h-11 w-11 place-items-center rounded-md bg-surface text-sea shadow-lift">
          <KindGlyph kind={it.meta.kind} />
        </span>
        <span className="rounded-full bg-surface/85 px-2.5 py-1 text-xs font-bold text-ink">{it.meta.kind}</span>
      </div>
      <div className="flex flex-1 flex-col p-5">
        <h3 className="font-display text-lg font-semibold leading-snug group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">{it.meta.name}</h3>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <Money v={l.price} size="md" />
          <span className="text-right text-sm text-soft">{l.count + (l.downBps > 0 ? 1 : 0)} parts</span>
        </div>
        <p className="mt-1 text-sm text-soft">{planSummary(l)}</p>
        <div className="mt-auto pt-4">
          <MiniRail rows={rs} progress={0} label={`${rs.length} payments, item released on the last`} />
          <p className="mt-2 text-sm">
            <span className="font-bold">{amountOf(l, 0) > 0n ? "Today" : "First payment"}:</span> <Money v={amountOf(l, amountOf(l, 0) > 0n ? 0 : 1)} size="sm" />
          </p>
        </div>
      </div>
    </Link>
  );
}

/** A plan in progress (dashboard carousel, plan lists). */
export function PlanCard({ it, now, you }: { it: Item; now: number; you?: boolean }) {
  const l = it.listing;
  const p = it.plan;
  const rs = rows(l, p, now);
  const st = statusName(it.status);
  const active = st === "Active";
  const next = rs.find((r) => r.state === "upcoming" || r.state === "grace" || r.state === "missed");
  const paidTo = rs[Math.min(p.paidCount, l.count)].at;
  return (
    <Link to={`/plan/${it.id}`} className="card flex h-full flex-col p-5 transition-transform duration-200 hover:-translate-y-0.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-mint/25 text-sea">
            <KindGlyph kind={it.meta.kind} className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate font-display font-semibold">{it.meta.name}</h3>
            <p className="text-xs text-soft">
              Plan {it.id}
              {you && p.mode === 1 ? ", smart account" : ""}
            </p>
          </div>
        </div>
        <StatusChip status={it.status} />
      </div>
      <div className="mt-5">
        <MiniRail rows={rs} progress={active ? nowAt(l, p, now) : paidTo} released={st === "PaidOff"} ended={st === "Foreclosed" || st === "Cancelled"} />
      </div>
      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <p className="text-xs text-soft">Paid</p>
          <p>
            <Money v={p.paid} size="sm" /> <span className="text-sm text-soft">of {units(l.price)}</span>
          </p>
        </div>
        {active && next && (
          <div className="text-right">
            <p className="text-xs text-soft">{next.state === "grace" ? "Due now" : next.state === "missed" ? "Missed" : "Next"}</p>
            <p className={`text-sm font-bold ${next.state === "grace" ? "text-honey" : next.state === "missed" ? "text-brick" : ""}`}>
              {next.state === "upcoming" ? relative(next.validAfter, now) : when(next.validBefore)}
            </p>
          </div>
        )}
      </div>
    </Link>
  );
}

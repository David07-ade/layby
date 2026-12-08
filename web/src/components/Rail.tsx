// The payment rail: Layby's one memorable element. A track from checkout to hand-over; every payment is a
// station placed at its real time; the fill shows how far the plan has come; the item waits at the end.
import { useLayoutEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { layoutLabels } from "./railLayout";
import type { Row } from "../lib/schedule";
import { units, when, duration } from "../lib/format";
import { txUrl, isRealTx } from "../lib/config";

const STATE_TEXT: Record<Row["state"], string> = {
  now: "Due at checkout",
  paid: "Paid",
  upcoming: "Upcoming",
  grace: "Due now",
  missed: "Missed",
  void: "Not charged",
  stopped: "Stopped",
};

function Station({ r, size }: { r: Row; size: "sm" | "lg" }) {
  const d = size === "lg" ? "h-6 w-6" : "h-3.5 w-3.5";
  const base = `relative grid place-items-center rounded-full ${d}`;
  switch (r.state) {
    case "paid":
      return (
        <span className={`${base} bg-mint text-[rgb(12_45_41)]`}>
          {size === "lg" && (
            <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" aria-hidden>
              <path d="M5 10.5l3.2 3.2L15 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </span>
      );
    case "grace":
      return (
        <span className={`${base} bg-surface border-[3px] border-honey`}>
          <span className="pulse-ring absolute inset-0 rounded-full border-2 border-honey" aria-hidden />
        </span>
      );
    case "missed":
      return (
        <span className={`${base} bg-brick text-white`}>
          {size === "lg" && (
            <svg viewBox="0 0 20 20" className="h-3 w-3" aria-hidden>
              <path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
            </svg>
          )}
        </span>
      );
    case "now":
      return <span className={`${base} bg-sea ring-4 ring-sea/20`} />;
    case "stopped":
      return <span className={`${base} border-2 border-dashed border-brick/60 bg-surface`} />;
    case "void":
      return <span className={`${base} border-2 border-dashed border-line/30 bg-bg`} />;
    default:
      return <span className={`${base} border-[3px] border-sea/70 bg-surface`} />;
  }
}

function EndCap({ released, ended, size }: { released?: boolean; ended?: boolean; size: "sm" | "lg" }) {
  const d = size === "lg" ? "h-9 w-9" : "h-5 w-5";
  const tone = released ? "bg-mint text-[rgb(12_45_41)]" : ended ? "bg-line/10 text-soft" : "bg-ink text-bg";
  return (
    <span className={`grid ${d} place-items-center rounded-md ${tone}`} aria-hidden>
      <svg viewBox="0 0 24 24" className={size === "lg" ? "h-5 w-5" : "h-3 w-3"}>
        <path d="M4 8.5L12 4l8 4.5v7L12 20l-8-4.5z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d="M4 8.5L12 13l8-4.5M12 13v7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export interface RailProps {
  rows: Row[];
  /** 0..1, how far the fill reaches */
  progress: number;
  showNow?: boolean;
  released?: boolean;
  ended?: boolean;
  endText?: string;
  size?: "sm" | "lg";
  label?: string;
}

/** Compact rail for cards: no labels, stations at their real times. */
export function MiniRail({ rows, progress, released, ended, label }: RailProps) {
  const reduce = useReducedMotion();
  return (
    <div className="flex items-center gap-2" role="img" aria-label={label || `${rows.filter((r) => r.state === "paid").length} of ${rows.length} payments made`}>
      <div className="relative h-3.5 flex-1">
        <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-line/15" />
        <motion.div
          className="absolute left-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-mint"
          initial={reduce ? false : { width: 0 }}
          animate={{ width: `${progress * 100}%` }}
          transition={{ duration: 0.9, ease: [0.2, 0.7, 0.2, 1] }}
        />
        {rows.map((r) => (
          <span key={r.k} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${r.at * 100}%` }}>
            <Station r={r} size="sm" />
          </span>
        ))}
      </div>
      <EndCap released={released} ended={ended} size="sm" />
    </div>
  );
}

const LABEL_W = 112; // px, matches w-28

function stateTone(r: Row) {
  return r.state === "missed" || r.state === "stopped" ? "text-brick" : r.state === "grace" ? "text-honey" : r.state === "paid" ? "text-sea" : "text-soft";
}

function StateText({ r, link }: { r: Row; link?: boolean }) {
  if (r.tx && isRealTx(r.tx) && link)
    return (
      <a className="link" href={txUrl(r.tx)} target="_blank" rel="noreferrer" tabIndex={-1}>
        {STATE_TEXT[r.state]}
      </a>
    );
  return <>{STATE_TEXT[r.state]}</>;
}

/** Track width in px, kept up to date as the layout changes. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((es) => setW(es[0].contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/**
 * Full rail. Wide screens: a horizontal track with each payment at its real time. Its labels sit in one row,
 * in two staggered rows when neighbours would touch, or in a grid under the track when there are too many
 * for the width, so they never overlap. Phones get a vertical timeline, which is also the accessible version.
 */
export function Rail({ rows, progress, showNow, released, ended, endText }: RailProps) {
  const reduce = useReducedMotion();
  const n = rows.length - 1;
  const name = (r: Row) => (r.k === 0 ? "Down payment" : `Payment ${r.k} of ${n}`);
  const dateOf = (r: Row) => (r.k === 0 ? (r.state === "now" ? "Today" : "Down payment") : when(r.validAfter));
  const end = endText || (released ? "Item released to the buyer" : ended ? "Item back with the seller" : "Item released on the last payment");
  const grace = rows[1] ? rows[1].validBefore - rows[1].validAfter : 0;
  const [trackRef, width] = useWidth<HTMLDivElement>();
  const lay = layoutLabels(
    rows.map((r) => r.at),
    width,
    LABEL_W,
  );
  const ease = [0.2, 0.7, 0.2, 1] as const;

  return (
    <div>
      {/* wide */}
      <div className="hidden md:block" aria-hidden>
        <div ref={trackRef} className={`relative mx-3 mr-14 h-10 ${showNow ? "mt-5" : ""}`}>
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-line/10" />
          <motion.div
            className="absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-mint"
            initial={reduce ? false : { width: 0 }}
            animate={{ width: `${progress * 100}%` }}
            transition={{ duration: 1.2, ease }}
          />
          {showNow && (
            <motion.div className="absolute top-0 bottom-0 w-0" initial={reduce ? false : { left: 0 }} animate={{ left: `${progress * 100}%` }} transition={{ duration: 1.2, ease }}>
              <span className="absolute -top-5 -translate-x-1/2 whitespace-nowrap rounded bg-ink px-1.5 py-0.5 text-[11px] font-bold text-bg">Now</span>
              <span className="absolute top-0 bottom-0 w-[2px] -translate-x-1/2 bg-ink" />
            </motion.div>
          )}
          {rows.map((r, i) => (
            <motion.span
              key={r.k}
              className="absolute top-1/2 -ml-3 -mt-3"
              style={{ left: `${r.at * 100}%` }}
              initial={reduce ? false : { scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.35, delay: reduce ? 0 : 0.15 + i * 0.07, ease }}
            >
              <Station r={r} size="lg" />
            </motion.span>
          ))}
          <span className="absolute -right-12 top-1/2 -translate-y-1/2">
            <EndCap released={released} ended={ended} size="lg" />
          </span>
        </div>

        {width > 0 && lay.mode !== "grid" && (
          <div className={`relative mx-3 mr-14 mt-3 ${lay.mode === "two" ? "h-[9.25rem]" : "h-[4.5rem]"}`}>
            {rows.map((r, i) => {
              const a = lay.align[i];
              return (
                <div
                  key={r.k}
                  className={`absolute w-28 ${a === "start" ? "text-left" : a === "end" ? "text-right" : "text-center"}`}
                  style={{ left: lay.left[i], top: lay.mode === "two" && i % 2 === 1 ? "4.75rem" : 0 }}
                >
                  <p className="font-display text-lg font-semibold leading-snug">{units(r.amount)}</p>
                  <p className="text-xs text-soft">{dateOf(r)}</p>
                  <p className={`text-xs font-bold ${stateTone(r)}`}>
                    <StateText r={r} link />
                  </p>
                </div>
              );
            })}
          </div>
        )}
        {width > 0 && lay.mode === "grid" && (
          <ol className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2">
            {rows.map((r) => (
              <li key={r.k} className="rounded-md border border-line/10 bg-surface/60 px-3 py-2">
                <p className="text-xs text-soft">{r.k === 0 ? "Down payment" : `Payment ${r.k}`}</p>
                <p className="font-display font-semibold leading-snug">{units(r.amount)}</p>
                <p className="text-xs text-soft">{dateOf(r)}</p>
                <p className={`text-xs font-bold ${stateTone(r)}`}>
                  <StateText r={r} link />
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* phones, and the accessible version everywhere */}
      <ol className="md:sr-only relative ml-3 border-l-2 border-line/10 pl-6">
        {rows.map((r) => (
          <li key={r.k} className="relative pb-5">
            <span className="absolute -left-[2.15rem] top-0.5">
              <Station r={r} size="lg" />
            </span>
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-display font-semibold">{name(r)}</p>
              <p className="font-display text-lg font-semibold">{units(r.amount)}</p>
            </div>
            <p className="text-sm text-soft">
              {r.k === 0 ? "Taken at checkout" : `${r.state === "paid" ? "Due" : r.state === "stopped" ? "Was due" : "Taken from"} ${when(r.validAfter)}${grace ? `, window open ${duration(grace)}` : ""}`}
              {". "}
              <span className={`font-bold ${r.state === "missed" || r.state === "stopped" ? "text-brick" : r.state === "grace" ? "text-honey" : r.state === "paid" ? "text-sea" : ""}`}>{STATE_TEXT[r.state]}</span>
              {r.tx && isRealTx(r.tx) && (
                <>
                  {" "}
                  <a className="link text-sea" href={txUrl(r.tx)} target="_blank" rel="noreferrer">
                    receipt
                  </a>
                </>
              )}
            </p>
          </li>
        ))}
        <li className="relative">
          <span className="absolute -left-[2.45rem] -top-1">
            <EndCap released={released} ended={ended} size="lg" />
          </span>
          <p className="font-display font-semibold">{end}</p>
        </li>
      </ol>
    </div>
  );
}

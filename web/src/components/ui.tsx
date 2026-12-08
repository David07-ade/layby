import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { animate, motion, useInView, useReducedMotion } from "framer-motion";
import { units, short, statusName } from "../lib/format";
import { addrUrl, txUrl, isRealTx } from "../lib/config";

const fmt2 = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Counts a number up from zero the first time it scrolls into view, then shows `final` exactly.
 * Shows the final text straight away with reduced motion.
 */
export function CountUp({ to, final, decimals = 2, duration = 0.9 }: { to: number; final: string; decimals?: number; duration?: number }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, margin: "-40px" });
  const zero = decimals ? fmt2(0) : "0";
  const [shown, setShown] = useState<string | null>(reduce ? null : zero);
  const done = useRef(false);
  useEffect(() => {
    if (reduce || !seen || done.current) return;
    done.current = true;
    const c = animate(0, to, {
      duration,
      ease: [0.2, 0.7, 0.2, 1],
      onUpdate: (x) => setShown(decimals ? fmt2(x) : String(Math.round(x))),
      onComplete: () => setShown(null),
    });
    return () => c.stop();
  }, [seen, reduce, to, decimals, duration]);
  return <span ref={ref}>{shown ?? final}</span>;
}

/** A money figure: the number carries the weight, the unit stays quiet. Always on a solid surface. */
export function Money({ v, size = "md", className = "", count = false }: { v: bigint; size?: "sm" | "md" | "lg" | "xl"; className?: string; count?: boolean }) {
  const cls = { sm: "text-base", md: "text-lg", lg: "text-2xl md:text-3xl", xl: "text-3xl md:text-4xl" }[size];
  return (
    <span className={`font-display font-semibold tracking-tight ${cls} ${className}`}>
      {count ? <CountUp to={Number(v) / 1e6} final={units(v)} /> : units(v)}
      <span className="ml-1 align-baseline text-[0.55em] font-bold text-soft">tUSD8</span>
    </span>
  );
}

/** A term with a plain-language explanation. Hover or focus on desktop, tap on phones. */
export function Tip({ children, tip }: { children: ReactNode; tip: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip.Root open={open} onOpenChange={setOpen} delayDuration={150}>
      <Tooltip.Trigger asChild>
        <button
          type="button"
          className="term text-left"
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            setOpen(true);
          }}
        >
          {children}
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side="top" sideOffset={6} collisionPadding={12} className="z-[70] max-w-[18rem] rounded-md bg-ink px-3 py-2 text-sm leading-snug text-bg shadow-lift">
          {tip}
          <Tooltip.Arrow className="fill-[rgb(var(--ink))]" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

const CHIP: Record<string, string> = {
  Listed: "bg-sea/10 text-sea",
  Active: "bg-mint/30 text-ink",
  PaidOff: "bg-ink text-bg",
  Foreclosed: "bg-brick/10 text-brick",
  Cancelled: "bg-line/10 text-soft",
  Delisted: "bg-line/10 text-soft",
  None: "bg-line/10 text-soft",
};
const LABEL: Record<string, string> = {
  Listed: "For sale",
  Active: "Paying",
  PaidOff: "Paid off",
  Foreclosed: "Missed payment",
  Cancelled: "Cancelled",
  Delisted: "Withdrawn",
  None: "Not listed",
};
export function StatusChip({ status }: { status: number }) {
  const n = statusName(status);
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${CHIP[n]}`}>{LABEL[n]}</span>;
}

export function AddressLink({ a, you, className = "" }: { a: string; you?: boolean; className?: string }) {
  return (
    <a className={`link font-bold ${className}`} href={addrUrl(a)} target="_blank" rel="noreferrer" title={a}>
      {short(a)}
      {you ? " (you)" : ""}
    </a>
  );
}

export function TxLink({ h, children }: { h: string; children?: ReactNode }) {
  if (!isRealTx(h)) return <span className="text-soft">{children || short(h)}</span>;
  return (
    <a className="link text-sea" href={txUrl(h)} target="_blank" rel="noreferrer">
      {children || short(h)}
    </a>
  );
}

export function CopyButton({ text, label = "Copy address" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      className="btn-quiet btn-sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
        } catch {
          /* clipboard blocked: nothing to do */
        }
      }}
      aria-live="polite"
    >
      {done ? "Copied" : label}
    </button>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-line/10 ${className}`} aria-hidden />;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line/20 px-6 py-10 text-center">
      <p className="font-display text-lg font-semibold">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-soft">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Scroll reveal for landing sections; off with reduced motion. */
export function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.55, delay, ease: [0.2, 0.7, 0.2, 1] }}
    >
      {children}
    </motion.div>
  );
}

export function PageHead({ title, sub, aside }: { title: ReactNode; sub?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-4 md:mb-8 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="text-3xl font-semibold md:text-4xl">{title}</h1>
        {sub && <div className="mt-2 max-w-2xl text-soft">{sub}</div>}
      </div>
      {aside}
    </header>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { v: NoInfer<T>; t: string; n?: number }[]; onChange(v: T): void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="no-scrollbar -mx-1 flex max-w-full gap-1 overflow-x-auto px-1">
      {options.map((o) => (
        <button
          key={o.v}
          role="tab"
          aria-selected={value === o.v}
          className={`min-h-[40px] shrink-0 rounded-full px-3.5 py-1.5 text-sm font-bold transition-colors ${value === o.v ? "bg-ink text-bg" : "text-soft hover:bg-line/10"}`}
          onClick={() => onChange(o.v)}
        >
          {o.t}
          {o.n != null && <span className={`ml-1.5 ${value === o.v ? "opacity-70" : "opacity-60"}`}>{o.n}</span>}
        </button>
      ))}
    </div>
  );
}

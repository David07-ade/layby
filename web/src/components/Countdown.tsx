import { motion, useReducedMotion } from "framer-motion";
import { countdown } from "../lib/format";

/**
 * A ring that empties as a payment approaches: full when the previous payment landed, closed when this one
 * is taken. In the grace window it turns honey and counts down to the window's end instead.
 */
export function CountdownRing(props: { from: number; to: number; now: number; size?: number; tone?: "upcoming" | "grace" | "missed"; caption?: string; text?: string }) {
  const { from, to, now, size = 168, tone = "upcoming", caption, text } = props;
  const reduce = useReducedMotion();
  const total = Math.max(1, to - from);
  const left = Math.max(0, to - now);
  const frac = Math.min(1, Math.max(0, left / total));
  const stroke = size > 120 ? 10 : 7;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const color = tone === "grace" ? "rgb(var(--honey))" : tone === "missed" ? "rgb(var(--brick))" : "rgb(var(--mint))";
  const ticks = 24;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="timer" aria-label={`${countdown(left)} left${caption ? `, ${caption}` : ""}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--line) / .1)" strokeWidth={stroke} />
        {Array.from({ length: ticks }, (_, i) => {
          const a = (i / ticks) * 2 * Math.PI;
          const r1 = r - stroke / 2 - 5;
          const r2 = r1 - (i % 6 === 0 ? 7 : 3);
          return (
            <line
              key={i}
              x1={size / 2 + r1 * Math.cos(a)}
              y1={size / 2 + r1 * Math.sin(a)}
              x2={size / 2 + r2 * Math.cos(a)}
              y2={size / 2 + r2 * Math.sin(a)}
              stroke="rgb(var(--line) / .25)"
              strokeWidth={1.5}
            />
          );
        })}
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={reduce ? false : { strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - frac) }}
          transition={{ duration: reduce ? 0 : 0.8, ease: "easeOut" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className={`font-display font-semibold leading-[1.15] ${size > 120 ? "text-2xl" : "text-base"}`}>{text ?? countdown(left)}</p>
          {caption && <p className="mt-1 text-xs text-soft">{caption}</p>}
        </div>
      </div>
    </div>
  );
}

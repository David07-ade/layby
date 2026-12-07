import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import type { Item } from "../lib/api/types";
import { rows } from "../lib/schedule";
import { units, when } from "../lib/format";
import { Money, TxLink } from "./ui";

const BITS = Array.from({ length: 22 }, (_, i) => ({
  x: Math.cos((i / 22) * Math.PI * 2) * (90 + (i % 3) * 30),
  y: Math.sin((i / 22) * Math.PI * 2) * (90 + (i % 3) * 30) - 20,
  r: (i * 47) % 360,
  c: i % 3 === 0 ? "bg-sea" : i % 3 === 1 ? "bg-mint" : "bg-honey",
  w: i % 2 ? "h-2 w-2 rounded-full" : "h-1.5 w-3 rounded-sm",
}));

export function SuccessMark() {
  const reduce = useReducedMotion();
  return (
    <div className="relative mx-auto grid h-24 w-24 place-items-center">
      {!reduce &&
        BITS.map((b, i) => (
          <motion.span
            key={i}
            className={`absolute ${b.w} ${b.c}`}
            initial={{ x: 0, y: 0, opacity: 0, rotate: 0, scale: 0.4 }}
            animate={{ x: b.x, y: b.y + 40, opacity: [0, 1, 1, 0], rotate: b.r, scale: 1 }}
            transition={{ duration: 1.5, delay: 0.25 + (i % 5) * 0.03, ease: [0.15, 0.6, 0.3, 1] }}
            aria-hidden
          />
        ))}
      <motion.div className="grid h-24 w-24 place-items-center rounded-full bg-mint" initial={reduce ? false : { scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 16 }}>
        <svg viewBox="0 0 48 48" className="h-12 w-12 text-[rgb(12_45_41)]" aria-hidden>
          <motion.path d="M13 25l7 7 15-16" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" initial={(reduce ? false : { pathLength: 0 }) as never} animate={{ pathLength: 1 } as never} transition={{ duration: 0.45, delay: 0.2 }} />
        </svg>
      </motion.div>
    </div>
  );
}

export function Success({ it, start, txs, how }: { it: Item; start: number; txs: { text: string; hash: string }[]; how: "wallet" | "account" }) {
  const l = it.listing;
  const rs = rows(l, { start, status: 2, paidCount: 0 }, start);
  const url = `${window.location.origin}/plan/${it.id}`;
  return (
    <div className="mx-auto max-w-3xl">
      <div className="text-center">
        <SuccessMark />
        <h1 className="mt-6 text-3xl font-semibold md:text-4xl">Your plan has started</h1>
        <p className="mx-auto mt-2 max-w-lg text-soft">
          {how === "wallet"
            ? "The down payment is in. Each signed payment is collected on its day, and the item is sent to you with the last one."
            : "The down payment is in. The collector's key can now pay this plan's instalments from your smart account, one at a time, on their days."}
        </p>
      </div>

      <section className="card mt-10 grid gap-8 p-6 md:grid-cols-[1fr_auto] md:p-8" aria-labelledby="receipt">
        <div>
          <h2 id="receipt" className="text-sm font-bold text-soft">
            Receipt
          </h2>
          <p className="mt-1 font-display text-xl font-semibold">{it.meta.name}</p>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div>
              <dt className="text-soft">Plan</dt>
              <dd className="font-bold">#{it.id}</dd>
            </div>
            <div>
              <dt className="text-soft">Paid today</dt>
              <dd>
                <Money v={rs[0].amount} size="sm" />
              </dd>
            </div>
            <div>
              <dt className="text-soft">Total price</dt>
              <dd>
                <Money v={l.price} size="sm" />
              </dd>
            </div>
            <div>
              <dt className="text-soft">Paying with</dt>
              <dd className="font-bold">{how === "wallet" ? "Signed payments" : "Smart account"}</dd>
            </div>
          </dl>
          <h3 className="mt-6 text-sm font-bold text-soft">Schedule</h3>
          <ol className="mt-2 divide-y divide-line/10 text-sm">
            {rs.map((r) => (
              <li key={r.k} className="flex justify-between gap-4 py-1.5">
                <span>{r.k === 0 ? "Down payment, paid" : `Payment ${r.k}, from ${when(r.validAfter)}`}</span>
                <span className="font-bold">{units(r.amount)}</span>
              </li>
            ))}
          </ol>
          {txs.length > 0 && (
            <>
              <h3 className="mt-6 text-sm font-bold text-soft">Transactions</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {txs.map((t) => (
                  <li key={t.hash}>
                    <TxLink h={t.hash}>{t.text}</TxLink>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="flex flex-col items-center gap-2 md:border-l md:border-line/10 md:pl-8">
          <div className="rounded-lg bg-white p-3">
            <QRCodeSVG value={url} size={148} fgColor="#0C2D29" bgColor="#FFFFFF" level="M" />
          </div>
          <p className="max-w-[11rem] text-center text-xs text-soft">Scan to follow this plan on another device</p>
        </div>
      </section>

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link to="/" className="btn-primary px-6">
          Go to dashboard
        </Link>
        <Link to={`/plan/${it.id}`} className="btn-quiet px-6">
          Open the plan
        </Link>
      </div>
    </div>
  );
}

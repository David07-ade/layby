import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useApp } from "../app/AppContext";
import { useItems, useNow } from "../app/queries";
import { Orbits } from "../components/Background";
import { Carousel } from "../components/Carousel";
import { ItemCard, PlanCard } from "../components/Cards";
import { MiniRail } from "../components/Rail";
import { CountdownRing } from "../components/Countdown";
import { Money, Reveal, Skeleton } from "../components/ui";
import { Accordion } from "../components/Accordion";
import { FAQ } from "../content/faq";
import { units } from "../lib/format";
import { rows } from "../lib/schedule";

const T = 1_000_000n;

/** The hero's moving part: a plan that pays itself off, one station at a time. Hover or focus pauses it. */
function HeroPlan() {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(reduce ? 2 : 0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (reduce || paused) return;
    const id = window.setInterval(() => setStep((s) => (s + 1) % 6), 2000);
    return () => window.clearInterval(id);
  }, [reduce, paused]);
  const paid = Math.min(step, 4);
  const l = { price: 120n * T, downBps: 2500, count: 3, interval: 604800, grace: 259200 };
  const start = 1_800_000_000;
  const done = paid >= 4;
  const plan = paid === 0 ? null : { start, status: done ? 3 : 2, paidCount: paid - 1 };
  const now = start + Math.max(0, paid - 1) * 604800 + 302400;
  const rs = rows(l, plan, now);
  const nextRow = rs.find((r) => r.state !== "paid");
  const fill = done ? 1 : plan ? rs[plan.paidCount].at + 0.16 : 0;
  const lastPaid = paid > 0 ? rs[paid - 1] : null;
  const paidSoFar = rs.slice(0, paid).reduce((s, r) => s + r.amount, 0n);
  const ease = [0.2, 0.7, 0.2, 1] as const;

  return (
    <div
      className="card relative w-full max-w-lg p-6 shadow-float md:p-7"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-soft">Event pass</p>
          <p className="font-display text-xl font-semibold leading-snug">Lagos Tech Fest, 3-day pass</p>
        </div>
        <Money v={l.price} size="md" className="shrink-0" />
      </div>

      <div className="relative mt-7">
        <MiniRail rows={rs} progress={fill} released={done} label="An example plan paying off" />
        {/* a pulse where the latest payment just landed */}
        {!reduce && lastPaid && (
          <div className="pointer-events-none absolute inset-y-0 left-0 right-7" aria-hidden>
            <motion.span
              key={`p${step}`}
              className="absolute top-1/2 -ml-3 -mt-3 h-6 w-6 rounded-full border-2 border-mint"
              style={{ left: `${lastPaid.at * 100}%` }}
              initial={{ scale: 0.4, opacity: 0.9 }}
              animate={{ scale: 2.2, opacity: 0 }}
              transition={{ duration: 0.9, ease: "easeOut" }}
            />
          </div>
        )}
        {!reduce && done && (
          <motion.span
            key={`d${step}`}
            className="pointer-events-none absolute -right-1 top-1/2 -mt-4 h-8 w-8 rounded-md border-2 border-mint"
            initial={{ scale: 0.6, opacity: 1 }}
            animate={{ scale: 2, opacity: 0 }}
            transition={{ duration: 1, ease: "easeOut" }}
            aria-hidden
          />
        )}
      </div>

      {/* one signed permission per payment; each is used up on its own day */}
      <ol className="mt-5 grid grid-cols-4 gap-2" aria-label="Signed payments">
        {rs.map((r, i) => {
          const used = i < paid;
          const next = !done && i === paid;
          return (
            <li key={r.k} className={`relative overflow-hidden rounded-md border px-2 py-2 text-center transition-colors duration-500 ${used ? "border-mint/60 bg-mint/15" : next ? "border-sea/50 bg-surface" : "border-line/10 bg-surface"}`}>
              <p className="font-display text-sm font-semibold">{units(r.amount)}</p>
              <p className={`text-[11px] font-bold ${used ? "text-sea" : next ? "text-ink" : "text-soft"}`}>
                {used ? "Collected" : next ? (i === 0 ? "Due today" : "Next") : "Signed"}
              </p>
              {used && !reduce && i === paid - 1 && (
                <motion.span className="absolute inset-0 bg-mint/40" initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.8 }} aria-hidden />
              )}
            </li>
          );
        })}
      </ol>

      <div className="mt-6 flex items-center gap-5">
        <CountdownRing from={0} to={4} now={4 - paid} size={84} tone="upcoming" text={`${paid} of 4`} caption="paid" />
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={step} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? undefined : { opacity: 0, y: -6 }} transition={{ duration: 0.3, ease }} className="min-w-0">
            {done ? (
              <>
                <p className="font-display text-lg font-semibold leading-snug">Paid off. The pass is yours.</p>
                <p className="text-sm text-soft">Released in the same transaction as the last payment.</p>
              </>
            ) : (
              <>
                <p className="font-display text-lg font-semibold leading-snug">{paid === 0 ? "4 payments signed, nothing taken yet" : paid === 1 ? "30.00 tUSD8 taken at checkout" : `Payment ${paid - 1} of 3 collected`}</p>
                <p className="text-sm text-soft">
                  {paid === 0 ? "Each signature is for one amount on one day." : `${units(paidSoFar)} paid. ${nextRow && nextRow.k > 0 ? `Next: ${units(nextRow.amount)} in a week.` : ""}`}
                </p>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

const STEPS = [
  { t: "Pick a plan", b: "Each item shows its whole schedule up front: how much today, how much later, and on which days." },
  { t: "Sign each payment once", b: "Your wallet signs one permission per payment, each for its exact amount and its own day. No open allowance." },
  { t: "Payments are collected on the day", b: "A collector submits each signed payment when it falls due. You can also pay early from your plan page." },
  { t: "The item is yours on the last one", b: "Layby holds the item the whole time and sends it to you in the same transaction as your final payment." },
  { t: "Change your mind, keep most of it", b: "Cancel any time, or miss a payment's window: you get back what you paid, minus the seller's restock fee." },
];

const TRUST = [
  { t: "No open allowance", b: "Every signature covers one payment: one amount, paid only to Layby, valid only inside its window." },
  { t: "The item is in escrow", b: "Sellers hand the item to the Layby contract when they list it, so anything for sale can always be delivered." },
  { t: "The collector can't move money elsewhere", b: "Its key can only pay your own plan into escrow, one payment at a time, inside the plan's dates." },
  { t: "You can stop it", b: "Cancel the plan, cancel your remaining signatures in the token itself, or revoke the collector's key per plan." },
];

export function Landing() {
  const { connect, demo } = useApp();
  const now = useNow(5000);
  const items = useItems();
  const forSale = (items.data || []).filter((x) => x.status === 1);
  const started = (items.data || []).filter((x) => x.plan.start).sort((a, b) => b.plan.start - a.plan.start);

  return (
    <div>
      {/* hero: fills the first screen */}
      <section className="relative flex min-h-[calc(100svh-4rem)] items-center overflow-hidden py-12 md:py-16">
        <Orbits />
        <div className="wrap relative grid items-center gap-12 lg:grid-cols-[1.1fr_1fr] xl:gap-20">
          <div>
            <motion.h1
              className="max-w-[13ch] pb-1 text-4xl font-semibold sm:text-5xl xl:text-6xl"
              initial={reduceMotion() ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }}
            >
              Pay for it in parts. Get it on the last one.
            </motion.h1>
            <p className="mt-6 max-w-xl text-lg text-soft">
              Tickets, software licences and course seats, paid in tUSD8 instalments on Aevum. The item waits in escrow while you pay, and every payment is signed for its exact amount and day.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/shop" className="btn-primary px-6">
                Browse the shop
              </Link>
              {!demo && (
                <button className="btn-quiet px-6" onClick={connect}>
                  Connect wallet
                </button>
              )}
            </div>
            {!demo && (
              <p className="mt-4 text-sm text-soft">
                No wallet handy? <a className="link text-sea" href="/?demo=1">Walk through the demo</a> with sample plans.
              </p>
            )}
          </div>
          <div className="flex justify-center lg:justify-end">
            <HeroPlan />
          </div>
        </div>
      </section>

      {/* how it works */}
      <section aria-labelledby="how" className="border-y border-line/10 bg-surface/50 py-16 md:py-24">
        <div className="wrap">
          <Reveal>
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div>
                <h2 id="how" className="text-2xl font-semibold md:text-3xl">
                  How a plan works
                </h2>
                <p className="mt-2 max-w-2xl text-soft">Layaway, not credit: nobody lends you anything, so there's no credit check. You get the item when it's paid for.</p>
              </div>
              <Link to="/how" className="link inline-flex min-h-[40px] shrink-0 items-center self-start font-bold text-sea md:self-auto">
                The full walk-through
              </Link>
            </div>
          </Reveal>
          <div className="mt-8">
            <Carousel label="How a plan works, step by step" slide="basis-[86%] sm:basis-[48%] lg:basis-[32%] 2xl:basis-[24%]">
              {STEPS.map((x, i) => (
                <article key={x.t} className="card flex h-full flex-col p-6">
                  <StepArt i={i} />
                  <h3 className="mt-5 text-lg font-semibold">
                    <span className="mr-2 text-sea">{i + 1}.</span>
                    {x.t}
                  </h3>
                  <p className="mt-2 text-soft">{x.b}</p>
                </article>
              ))}
            </Carousel>
          </div>
        </div>
      </section>

      {/* featured */}
      <section aria-labelledby="featured" className="py-16 md:py-24">
        <div className="wrap">
          <Reveal>
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 id="featured" className="text-2xl font-semibold md:text-3xl">
                  {forSale.length || items.isLoading ? "For sale now" : "Recent plans on Aevum"}
                </h2>
                <p className="mt-2 text-soft">
                  {forSale.length || items.isLoading ? "Every price shows what you pay today and the rest of the schedule." : "Nothing is listed right now. These are the latest real plans, read live from the chain."}
                </p>
              </div>
              <Link to="/shop" className="link hidden shrink-0 font-bold text-sea sm:inline">
                See the shop
              </Link>
            </div>
          </Reveal>
          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {items.isLoading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-72" />)}
            {items.isError && <p className="text-brick">Couldn't reach Aevum just now. It'll retry shortly.</p>}
            {forSale.slice(0, 4).map((it, i) => (
              <Reveal key={it.id} delay={i * 0.06} className={i === 3 ? "hidden 2xl:block" : ""}>
                <ItemCard it={it} now={now} />
              </Reveal>
            ))}
            {!items.isLoading &&
              !forSale.length &&
              started.slice(0, 4).map((it, i) => (
                <Reveal key={it.id} delay={i * 0.06} className={i === 3 ? "hidden 2xl:block" : ""}>
                  <PlanCard it={it} now={now} />
                </Reveal>
              ))}
          </div>
        </div>
      </section>

      {/* safety */}
      <section aria-labelledby="safety" className="bg-ink py-16 text-bg md:py-24">
        <div className="wrap">
          <Reveal>
            <h2 id="safety" className="max-w-2xl text-2xl font-semibold md:text-3xl">
              Built so nobody can take more than the next payment
            </h2>
          </Reveal>
          <div className="mt-10 grid grid-cols-1 gap-x-12 gap-y-8 md:grid-cols-2 xl:grid-cols-4">
            {TRUST.map((x, i) => (
              <Reveal key={x.t} delay={i * 0.08}>
                <div className="border-l-2 border-mint pl-4">
                  <h3 className="text-lg font-semibold">{x.t}</h3>
                  <p className="mt-1 opacity-80">{x.b}</p>
                </div>
              </Reveal>
            ))}
          </div>
          <p className="mt-10 text-sm opacity-80">
            The full safety model, with every key and what limits it, is in the{" "}
            <Link className="font-bold text-mint underline underline-offset-2" to="/spec#safety">
              protocol spec
            </Link>
            .
          </p>
        </div>
      </section>

      {/* faq */}
      <section aria-labelledby="faq" className="py-16 md:py-24">
        <div className="wrap grid grid-cols-1 gap-8 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
          <Reveal>
            <h2 id="faq" className="text-2xl font-semibold md:text-3xl">
              Questions people ask first
            </h2>
            <p className="mt-2 max-w-md text-soft">Short answers. The rest are on the FAQ page, and the exact rules are in the spec.</p>
            <Link to="/faq" className="btn-quiet mt-5 px-5">
              All questions
            </Link>
          </Reveal>
          <Accordion items={FAQ.filter((x) => x.top)} first={0} />
        </div>
      </section>

      {/* CTA */}
      <section className="border-t border-line/10 bg-surface/50 py-14">
        <div className="wrap flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-semibold">Start with a few test dollars</h2>
            <p className="mt-1 text-soft">Get tQDAY for fees and tUSD8 from the Aevum faucet, then pick something from the shop.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            {!demo && (
              <button className="btn-primary px-6" onClick={connect}>
                Connect wallet
              </button>
            )}
            <Link to="/shop" className="btn-quiet px-6">
              Open the shop
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

const reduceMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Small drawings for the five steps, in the rail's own vocabulary. */
function StepArt({ i }: { i: number }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 120 40" className="h-10 w-28 text-sea" aria-hidden>
      <line x1="8" y1="20" x2="100" y2="20" stroke="rgb(var(--line) / .15)" strokeWidth="3" strokeLinecap="round" />
      {i >= 2 && <line x1="8" y1="20" x2={i === 2 ? 54 : 100} y2="20" stroke="rgb(var(--mint))" strokeWidth="3" strokeLinecap="round" />}
      {[8, 31, 54, 77, 100].map((x, k) => {
        const paid = (i === 2 && k <= 2) || i >= 3;
        const ring = i === 0 && k === 0;
        const signed = i === 1;
        return <circle key={x} cx={x} cy="20" r={signed ? 5 : 4.5} fill={paid ? "rgb(var(--mint))" : "rgb(var(--surface))"} stroke={ring || signed || !paid ? "currentColor" : "none"} strokeWidth={ring ? 3 : 2} />;
      })}
      {i === 1 && <path d="M28 8l6-4 3 3-6 4z M27 9l-1 4 4-1" {...p} strokeWidth={1.6} />}
      {i === 3 && <path d="M107 13l6 3.5v7l-6 3.5-6-3.5v-7z" fill="rgb(var(--mint))" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />}
      {i !== 3 && <rect x="106" y="13" width="12" height="14" rx="3" fill={i === 4 ? "rgb(var(--line) / .12)" : "rgb(var(--ink))"} />}
      {i === 4 && <path d="M60 32c-14 0-24-4-30-10M30 22l1 6-6-1" {...p} stroke="rgb(var(--brick))" strokeWidth={1.8} />}
    </svg>
  );
}

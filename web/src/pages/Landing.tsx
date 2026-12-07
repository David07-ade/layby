import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { useApp } from "../app/AppContext";
import { useItems, useNow } from "../app/queries";
import { Orbits } from "../components/Background";
import { Carousel } from "../components/Carousel";
import { ItemCard, PlanCard } from "../components/Cards";
import { MiniRail } from "../components/Rail";
import { CountdownRing } from "../components/Countdown";
import { Money, Reveal, Skeleton } from "../components/ui";
import { rows } from "../lib/schedule";

const T = 1_000_000n;

/** The hero's moving part: a plan that pays itself off, one station at a time. */
function HeroPlan() {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(reduce ? 2 : 0);
  useEffect(() => {
    if (reduce) return;
    const id = window.setInterval(() => setStep((s) => (s + 1) % 6), 1800);
    return () => window.clearInterval(id);
  }, [reduce]);
  const paid = Math.min(step, 4);
  const l = { price: 120n * T, downBps: 2500, count: 3, interval: 604800, grace: 259200 };
  const start = 1_800_000_000;
  const done = paid >= 4;
  const plan = paid === 0 ? null : { start, status: done ? 3 : 2, paidCount: paid - 1 };
  const now = start + Math.max(0, paid - 1) * 604800 + 302400;
  const rs = rows(l, plan, now);
  const nextRow = rs.find((r) => r.state !== "paid");
  return (
    <div className="card relative w-full max-w-md p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-soft">Event pass</p>
          <p className="font-display text-xl font-semibold">Lagos Tech Fest, 3-day pass</p>
        </div>
        <Money v={l.price} size="md" />
      </div>
      <div className="mt-6">
        <MiniRail rows={rs} progress={done ? 1 : plan ? rs[plan.paidCount].at + 0.16 : 0} released={done} label="An example plan paying off" />
      </div>
      <div className="mt-6 flex items-center gap-5">
        <CountdownRing from={0} to={4} now={4 - paid} size={84} tone="upcoming" text={done ? "4 of 4" : `${paid} of 4`} caption="paid" />
        <motion.div key={step} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="min-w-0">
          {done ? (
            <>
              <p className="font-display text-lg font-semibold">Paid off. The pass is yours.</p>
              <p className="text-sm text-soft">Released automatically with the last payment.</p>
            </>
          ) : (
            <>
              <p className="font-display text-lg font-semibold">
                {paid === 0 ? "30.00 tUSD8 today" : `Payment ${paid} of 3 collected`}
              </p>
              <p className="text-sm text-soft">{nextRow && nextRow.k > 0 ? `Next: ${(Number(nextRow.amount) / 1e6).toFixed(2)} tUSD8 in a week` : "Signed once, collected on the day"}</p>
            </>
          )}
        </motion.div>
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
    <div className="space-y-20 md:space-y-28">
      {/* hero */}
      <section className="relative -mx-4 -mt-6 overflow-hidden px-4 pb-10 pt-10 md:-mx-6 md:-mt-10 md:px-6 md:pb-16 md:pt-20">
        <Orbits />
        <div className="relative grid items-center gap-10 md:grid-cols-[1.15fr_1fr]">
          <div>
            <h1 className="max-w-[14ch] text-4xl font-semibold md:text-5xl">Pay for it in parts. Get it on the last one.</h1>
            <p className="mt-5 max-w-xl text-lg text-soft">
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
          <div className="flex justify-center md:justify-end">
            <HeroPlan />
          </div>
        </div>
      </section>

      {/* how it works */}
      <Reveal>
        <section aria-labelledby="how">
          <h2 id="how" className="text-2xl font-semibold md:text-3xl">
            How a plan works
          </h2>
          <p className="mt-2 max-w-2xl text-soft">Layaway, not credit: nobody lends you anything, so there's no credit check. You get the item when it's paid for.</p>
          <div className="mt-8">
            <Carousel label="How a plan works, step by step">
              {STEPS.map((s, i) => (
                <article key={s.t} className="card h-full p-6">
                  <p className="font-display text-3xl font-semibold text-sea" aria-hidden>
                    {i + 1}
                  </p>
                  <h3 className="mt-6 text-lg font-semibold">
                    <span className="sr-only">Step {i + 1}: </span>
                    {s.t}
                  </h3>
                  <p className="mt-2 text-soft">{s.b}</p>
                </article>
              ))}
            </Carousel>
          </div>
        </section>
      </Reveal>

      {/* featured */}
      <Reveal>
        <section aria-labelledby="featured">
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
          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.isLoading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-72" />)}
            {items.isError && <p className="text-brick">Couldn't reach Aevum just now. It'll retry shortly.</p>}
            {forSale.slice(0, 3).map((it) => (
              <ItemCard key={it.id} it={it} now={now} />
            ))}
            {!items.isLoading && !forSale.length && started.slice(0, 3).map((it) => <PlanCard key={it.id} it={it} now={now} />)}
          </div>
        </section>
      </Reveal>

      {/* safety */}
      <Reveal>
        <section aria-labelledby="safety" className="rounded-xl bg-ink px-6 py-10 text-bg md:px-12 md:py-14">
          <h2 id="safety" className="max-w-xl text-2xl font-semibold md:text-3xl">
            Built so nobody can take more than the next payment
          </h2>
          <div className="mt-8 grid grid-cols-1 gap-x-10 gap-y-8 md:grid-cols-2">
            {TRUST.map((x) => (
              <div key={x.t} className="border-l-2 border-mint pl-4">
                <h3 className="text-lg font-semibold">{x.t}</h3>
                <p className="mt-1 opacity-80">{x.b}</p>
              </div>
            ))}
          </div>
        </section>
      </Reveal>

      {/* CTA */}
      <Reveal>
        <section className="flex flex-col items-start justify-between gap-6 border-t border-line/10 pt-10 md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-semibold">Start with a few test dollars</h2>
            <p className="mt-1 text-soft">Get tQDAY for fees and tUSD8 from the Aevum faucet, then pick something from the shop.</p>
          </div>
          <div className="flex gap-3">
            {!demo && (
              <button className="btn-primary px-6" onClick={connect}>
                Connect wallet
              </button>
            )}
            <Link to="/shop" className="btn-quiet px-6">
              Open the shop
            </Link>
          </div>
        </section>
      </Reveal>
    </div>
  );
}

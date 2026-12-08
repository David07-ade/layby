import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { useApp } from "../app/AppContext";
import { useBalance, useManyEvents, useMyPlans, useNow, useSmartAccount } from "../app/queries";
import { rows, type Row } from "../lib/schedule";
import { CFG } from "../lib/config";
import { short, unitsShort, when } from "../lib/format";
import type { Item } from "../lib/api/types";
import { Money, CopyButton, Skeleton, Empty, Tip, CountUp } from "../components/ui";
import { CountdownRing } from "../components/Countdown";
import { Carousel } from "../components/Carousel";
import { PlanCard } from "../components/Cards";
import { Activity } from "../components/Activity";
import { Sheet } from "../components/Sheet";

function BalanceCard() {
  const { me } = useApp();
  const bal = useBalance();
  const acct = useSmartAccount();
  const [open, setOpen] = useState(false);
  return (
    <section className="card relative overflow-hidden p-6" aria-labelledby="bal">
      <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full border-[18px] border-mint/20" aria-hidden />
      <h2 id="bal" className="text-sm font-bold text-soft">
        Wallet balance
      </h2>
      <div className="mt-2 min-h-[3rem]">{bal.data ? <Money v={bal.data.token} size="xl" count /> : <Skeleton className="h-10 w-48" />}</div>
      <p className="mt-1 text-sm text-soft">
        {bal.data ? `${unitsShort(bal.data.gas, 18)} tQDAY for network fees` : " "}
        {acct.data?.deployed ? (
          <>
            <br />
            <Link to="/account" className="link">
              Smart account: {unitsShort(acct.data.balance, 6, 2)} tUSD8
            </Link>
          </>
        ) : null}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-line/5 px-2.5 py-1.5 text-sm font-bold" title={me || ""}>
          {short(me)}
        </span>
        <CopyButton text={me || ""} label="Copy" />
        <button className="btn-quiet btn-sm" onClick={() => setOpen(true)}>
          Receive
        </button>
        <a className="btn-quiet btn-sm" href={CFG.faucet} target="_blank" rel="noreferrer">
          Faucet
        </a>
      </div>
      <Sheet open={open} onOpenChange={setOpen} title="Receive tUSD8 or tQDAY" description="Scan to send to this wallet on Aevum testnet (chain 44005). Only send test tokens.">
        <div className="flex flex-col items-center gap-4">
          <div className="rounded-lg bg-white p-4">
            <QRCodeSVG value={me || ""} size={196} fgColor="#0C2D29" bgColor="#FFFFFF" level="M" />
          </div>
          <p className="break-all text-center font-bold">{me}</p>
          <div className="flex gap-2">
            <CopyButton text={me || ""} />
            <a className="btn-quiet btn-sm" href={CFG.faucet} target="_blank" rel="noreferrer">
              Open the faucet
            </a>
          </div>
        </div>
      </Sheet>
    </section>
  );
}

interface Due {
  it: Item;
  row: Row;
  from: number;
}

function NextPayment({ plans, now }: { plans: Item[]; now: number }) {
  const due = useMemo(() => {
    const list: Due[] = [];
    for (const it of plans) {
      if (it.status !== 2) continue;
      const rs = rows(it.listing, it.plan, now);
      const r = rs.find((x) => x.state === "upcoming" || x.state === "grace" || x.state === "missed");
      if (r) list.push({ it, row: r, from: r.state === "upcoming" ? Math.max(it.plan.start, rs[r.k - 1].validAfter || it.plan.start) : r.validAfter });
    }
    const rank = (d: Due) => (d.row.state === "missed" ? 0 : d.row.state === "grace" ? 1 : 2);
    return list.sort((a, b) => rank(a) - rank(b) || a.row.validAfter - b.row.validAfter);
  }, [plans, now]);
  const d = due[0];

  return (
    <section className="card p-6" aria-labelledby="next">
      <h2 id="next" className="text-sm font-bold text-soft">
        Next payment
      </h2>
      {!d ? (
        <div className="mt-3">
          <p className="font-display text-xl font-semibold">Nothing due</p>
          <p className="mt-1 text-soft">All your running plans are up to date.</p>
        </div>
      ) : (
        <div className="mt-4 flex items-center gap-5">
          <CountdownRing
            from={d.from}
            to={d.row.state === "upcoming" ? d.row.validAfter : d.row.validBefore}
            now={now}
            size={132}
            tone={d.row.state === "upcoming" ? "upcoming" : d.row.state === "grace" ? "grace" : "missed"}
            caption={d.row.state === "upcoming" ? "until due" : d.row.state === "grace" ? "to pay" : "window closed"}
          />
          <div className="min-w-0">
            <Money v={d.row.amount} size="lg" />
            <p className="mt-1 truncate font-bold">{d.it.meta.name}</p>
            <p className="text-sm text-soft">
              {d.row.state === "upcoming"
                ? `Payment ${d.row.k} of ${d.it.listing.count}, taken ${when(d.row.validAfter)}`
                : d.row.state === "grace"
                  ? `Due now. Pay by ${when(d.row.validBefore)}`
                  : "This payment's window closed"}
            </p>
            <Link className="btn-quiet btn-sm mt-3" to={`/plan/${d.it.id}`}>
              {d.row.state === "missed" ? "See what happens" : "Open plan"}
            </Link>
          </div>
        </div>
      )}
      {due.length > 1 && <p className="mt-4 border-t border-line/10 pt-3 text-sm text-soft">{due.length - 1} more scheduled after this.</p>}
    </section>
  );
}

function Stat({ label, children, tip }: { label: string; children: React.ReactNode; tip?: string }) {
  return (
    <div className="card p-4">
      <p className="text-sm text-soft">{tip ? <Tip tip={tip}>{label}</Tip> : label}</p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

export function Dashboard() {
  const now = useNow();
  const plans = useMyPlans();
  const list = plans.data || [];
  const byId = useMemo(() => new Map(list.map((x) => [x.id, x])), [list]);
  const { events, loading } = useManyEvents(list.map((x) => x.id));
  const active = list.filter((x) => x.status === 2);
  const paidOff = list.filter((x) => x.status === 3).length;
  const totalPaid = list.reduce((s, x) => s + x.plan.paid, 0n);
  const owed = active.reduce((s, x) => s + x.listing.price - x.plan.paid, 0n);
  const ordered = [...active, ...list.filter((x) => x.status !== 2)];

  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-3xl font-semibold md:text-4xl">Your plans</h1>
        <p className="mt-1 text-soft">{active.length ? `${active.length} running. Payments are collected on their day; you can always pay early.` : "Pick something from the shop to start a plan."}</p>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BalanceCard />
        {plans.isLoading ? <Skeleton className="h-60" /> : <NextPayment plans={list} now={now} />}
      </div>

      <section aria-label="Totals" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total paid" tip="Everything you've paid across all plans, down payments included.">
          <Money v={totalPaid} size="md" count />
        </Stat>
        <Stat label="Still to pay" tip="What's left on your running plans. Nothing is taken before its day.">
          <Money v={owed} size="md" count />
        </Stat>
        <Stat label="Running">
          <span className="font-display text-xl font-semibold"><CountUp to={active.length} final={String(active.length)} decimals={0} duration={0.6} /></span>
        </Stat>
        <Stat label="Paid off">
          <span className="font-display text-xl font-semibold"><CountUp to={paidOff} final={String(paidOff)} decimals={0} duration={0.6} /></span>
        </Stat>
      </section>

      <section aria-labelledby="mine">
        <div className="mb-4 flex items-end justify-between">
          <h2 id="mine" className="text-xl font-semibold">
            Plans
          </h2>
          <Link className="link inline-flex min-h-[40px] items-center font-bold text-sea" to="/shop">
            Find more
          </Link>
        </div>
        {plans.isLoading ? (
          <Skeleton className="h-44" />
        ) : ordered.length ? (
          <Carousel label="Your plans">
            {ordered.map((it) => (
              <PlanCard key={it.id} it={it} now={now} you />
            ))}
          </Carousel>
        ) : (
          <Empty title="No plans yet" action={<Link className="btn-primary" to="/shop">Browse the shop</Link>}>
            When you start a plan it shows here, with its schedule and a countdown to each payment.
          </Empty>
        )}
      </section>

      <section aria-labelledby="act">
        <h2 id="act" className="mb-4 text-xl font-semibold">
          Activity
        </h2>
        <Activity events={events} items={byId} loading={loading || plans.isLoading} />
      </section>
    </div>
  );
}

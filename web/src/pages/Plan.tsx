import { useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useApp } from "../app/AppContext";
import { useAccountAddress, useEvents, useItem, useNow, useSmartAccount } from "../app/queries";
import { useAction } from "../app/useAction";
import { rows, nowAt, refundOf, markStopped } from "../lib/schedule";
import { planSummary, statusName, tok, when, same, units } from "../lib/format";
import type { Item, Steps } from "../lib/api/types";
import { Rail } from "../components/Rail";
import { CountdownRing } from "../components/Countdown";
import { KindGlyph } from "../components/Cards";
import { Activity } from "../components/Activity";
import { AddressLink, Empty, Money, Skeleton, StatusChip, Tip } from "../components/ui";
import { Sheet } from "../components/Sheet";
import { StepList } from "../components/StepList";
import { SuccessMark } from "../components/Success";

type ActKey = "pay" | "collect" | "foreclose" | "cancel" | "stop" | "revoke";

export function PlanPage() {
  const id = Number(useParams().id);
  const { me, api, connect } = useApp();
  const now = useNow();
  const q = useItem(id);
  const ev = useEvents(id, !!q.data?.plan.start);
  const acctAddr = useAccountAddress();
  const acct = useSmartAccount();
  const action = useAction();
  const [sheet, setSheet] = useState<ActKey | null>(null);
  const [okKey, setOkKey] = useState<ActKey | null>(null);
  const items = useMemo(() => new Map<number, Item>(q.data ? [[q.data.id, q.data]] : []), [q.data]);

  if (q.isLoading) return <Skeleton className="h-96" />;
  const it = q.data;
  if (!it || !it.plan.start)
    return (
      <Empty
        title="No plan here yet"
        action={
          it && it.status === 1 ? (
            <Link className="btn-primary" to={`/item/${id}`}>
              See the item
            </Link>
          ) : (
            <Link className="btn-primary" to="/shop">
              Back to the shop
            </Link>
          )
        }
      >
        {it && it.status === 1 ? "This item is for sale, and nobody has started paying for it." : `There's no plan with number ${String(id)}.`}
      </Empty>
    );

  const l = it.listing;
  const p = it.plan;
  const txByK: Record<number, string> = {};
  for (const e of ev.data || []) if (e.name === "Paid" && e.k != null) txByK[e.k] = e.tx;
  const rs = rows(l, p, now, txByK);
  const st = statusName(it.status);
  const active = st === "Active";
  const isBuyer = same(me, p.buyer) || same(acctAddr.data, p.buyer);
  const next = rs.find((r) => r.state === "upcoming" || r.state === "grace" || r.state === "missed");
  const missed = rs.some((r) => r.state === "missed");
  const left = active ? rs.filter((r) => r.state !== "paid" && r.state !== "void").reduce((s, r) => s + r.amount, 0n) : 0n;
  const remainingAuths = active && p.mode === 0 ? l.count - p.paidCount : 0;
  const { refund, restock } = refundOf(l, p.paid);
  const settleEv = (ev.data || []).find((e) => e.name === "Foreclosed" || e.name === "Cancelled");
  const stopped = active && it.stopped;
  // what the timeline shows: once future payments are stopped, nothing more will be collected
  const shown = stopped ? markStopped(rs) : rs;
  const key = active && p.mode === 1 && same(acctAddr.data, p.buyer) ? acct.data?.sessions.find((s) => s.active && s.session.planId === id) : undefined;
  const ctx = () => ({ deadline: next ? when(next.validBefore) : undefined });

  const ACTS: Record<ActKey, { title: string; body: ReactNode; cta: string; danger?: boolean; fn: (L: Steps) => Promise<unknown>; done: string }> = {
    pay: {
      title: `Pay payment ${next?.k} now`,
      body: <>Pays {next ? tok(next.amount) : ""} from {p.mode === 1 ? "your smart account" : "your wallet"} straight away, so it doesn't wait for the collector. Early payment is always allowed.</>,
      cta: `Pay ${next ? units(next.amount) : ""} tUSD8`,
      fn: (L) => api.payNow(L, it),
      done: "Payment made",
    },
    collect: {
      title: `Collect payment ${next?.k}`,
      body: <>Anyone can submit the buyer's signed payment while its window is open. You only pay the network fee; the money goes into escrow for this plan.</>,
      cta: "Collect it",
      fn: (L) => api.collect(L, it),
      done: "Payment collected",
    },
    foreclose: {
      title: "Settle this plan",
      body: (
        <>
          Payment {next?.k}'s window has closed. Settling refunds <b>{tok(refund)}</b> to the buyer and returns the item to the seller, who keeps the {tok(restock)} restock fee. Anyone can do this.
        </>
      ),
      cta: "Settle the plan",
      danger: true,
      fn: (L) => api.foreclose(L, it),
      done: "Plan settled",
    },
    cancel: {
      title: "Cancel this plan?",
      body: (
        <div className="space-y-3">
          <RefundMath paid={p.paid} restock={restock} refund={refund} />
          <p>The item goes back to the seller and no further payments are taken. This can't be undone.</p>
        </div>
      ),
      cta: `Cancel and refund ${units(refund)} tUSD8`,
      danger: true,
      fn: (L) => api.cancel(L, it),
      done: "Plan cancelled",
    },
    stop: {
      title: "Stop future payments?",
      body: (
        <div className="space-y-3">
          <p>
            This cancels your {remainingAuths} remaining signed payment{remainingAuths > 1 ? "s" : ""} inside the tUSD8 contract itself, so nobody can collect them. Each takes one signature and one transaction.
          </p>
          <p>
            The plan then ends when payment {p.paidCount + 1}'s window closes{rs[p.paidCount + 1] ? `, ${when(rs[p.paidCount + 1].validBefore)}` : ""}, with the same refund as cancelling:
          </p>
          <RefundMath paid={p.paid} restock={restock} refund={refund} />
        </div>
      ),
      cta: `Cancel ${remainingAuths} signed payment${remainingAuths > 1 ? "s" : ""}`,
      danger: true,
      fn: (L) => api.stopFuture(L, it),
      done: "Future payments stopped",
    },
    revoke: {
      title: "Revoke the collector's key?",
      body: (
        <div className="space-y-3">
          <p>The collector can then no longer pay this plan from your smart account. Your other plans keep their own keys.</p>
          <p>Pay each instalment yourself from this page, or the plan ends when payment {next?.k}'s window closes, with the same refund as cancelling: {tok(refund)}.</p>
        </div>
      ),
      cta: "Revoke the key",
      danger: true,
      fn: (L) => api.revokeSession(L, p.buyer, key!.key, id),
      done: "Collector key revoked",
    },
  };

  const open = (k: ActKey) => {
    if (!me) return connect();
    action.reset();
    setOkKey(null);
    setSheet(k);
  };
  const go = async () => {
    if (!sheet) return;
    const a = ACTS[sheet];
    const r = await action.run(a.fn, { done: a.done, ctx });
    if (r.ok) setOkKey(sheet);
  };

  const buttons: { k: ActKey; label: string; style: string; hint: string }[] = [];
  if (active && isBuyer && next && next.state !== "missed") buttons.push({ k: "pay", label: `Pay payment ${next.k} now`, style: "btn-primary", hint: "Skip the wait and pay this one from your " + (p.mode === 1 ? "smart account." : "wallet.") });
  if (active && p.mode === 0 && !stopped && next?.state === "grace") buttons.push({ k: "collect", label: `Collect payment ${next.k}`, style: "btn-quiet", hint: "Anyone can submit a due, signed payment." });
  if (active && missed) buttons.push({ k: "foreclose", label: "Settle this plan", style: "btn-primary", hint: "The window closed unpaid. Anyone can settle." });
  if (active && isBuyer) buttons.push({ k: "cancel", label: "Cancel plan", style: "btn-danger-quiet", hint: `Refund ${tok(refund)}, item back to the seller.` });
  if (active && isBuyer && p.mode === 0 && remainingAuths > 0 && !stopped) buttons.push({ k: "stop", label: "Stop future payments", style: "btn-danger-quiet", hint: "Cancel your remaining signatures in the token." });
  if (key) buttons.push({ k: "revoke", label: "Revoke collector key", style: "btn-danger-quiet", hint: "This plan only. Pay by hand afterwards." });

  const ringTo = next ? (next.state === "upcoming" ? next.validAfter : next.validBefore) : 0;
  const ringFrom = next ? (next.state === "upcoming" ? Math.max(p.start, rs[next.k - 1]?.validAfter || p.start) : next.validAfter) : 0;

  return (
    <div className="space-y-10">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link to={me ? "/" : "/shop"} className="link text-soft">
          {me ? "Your plans" : "Shop"}
        </Link>
        <span className="px-2 text-soft" aria-hidden>
          /
        </span>
        <span aria-current="page">Plan {id}</span>
      </nav>

      <header className="grid grid-cols-1 gap-6 md:grid-cols-[1fr_auto] md:items-end">
        <div className="flex items-start gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-mint/30 text-sea">
            <KindGlyph kind={it.meta.kind} className="h-7 w-7" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-3xl font-semibold md:text-4xl">{it.meta.name}</h1>
              <StatusChip status={it.status} />
            </div>
            <p className="mt-1 text-soft">
              Plan {id}. {planSummary(l)}. Bought by <AddressLink a={p.buyer} you={isBuyer} />
              {p.mode === 1 ? " (smart account)" : ""} from <AddressLink a={l.merchant} />.
            </p>
          </div>
        </div>
        <div className="md:text-right">
          <Money v={l.price} size="xl" />
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 md:gap-4 md:grid-cols-[1fr_1fr_1.3fr]">
        <Fact label="Paid so far">
          <Money v={p.paid} size="lg" />
        </Fact>
        <Fact label="Left to pay">
          <Money v={left} size="lg" />
        </Fact>
        <div className="card col-span-2 flex items-center gap-4 p-5 md:col-span-1">
          {stopped && next && next.state !== "missed" ? (
            <div>
              <p className="text-sm text-soft">Next payment</p>
              <p className="font-display text-lg font-semibold text-brick">Payments stopped</p>
              <p className="text-sm text-soft">
                This plan will end after the grace period, on {when(next.validBefore)}. You can still pay {tok(next.amount)} by hand before then.
              </p>
            </div>
          ) : active && next ? (
            <>
              <CountdownRing from={ringFrom} to={ringTo} now={now} size={96} tone={next.state as "upcoming" | "grace" | "missed"} caption={next.state === "upcoming" ? "until due" : next.state === "grace" ? "to pay" : "closed"} />
              <div className="min-w-0">
                <p className="text-sm text-soft">{next.state === "grace" ? "Due now" : next.state === "missed" ? "Missed payment" : "Next payment"}</p>
                <Money v={next.amount} size="md" />
                <p className="text-sm text-soft">{next.state === "upcoming" ? `Taken from ${when(next.validAfter)}` : next.state === "grace" ? `Pay by ${when(next.validBefore)}` : `Window closed ${when(next.validBefore)}`}</p>
              </div>
            </>
          ) : (
            <div>
              <p className="text-sm text-soft">Next payment</p>
              <p className="font-display text-lg font-semibold">None. This plan is settled.</p>
            </div>
          )}
        </div>
      </div>

      <section className="card p-6 md:p-8" aria-labelledby="tl">
        <h2 id="tl" className="mb-8 text-xl font-semibold">
          Timeline
        </h2>
        <Rail
          rows={shown}
          progress={active ? nowAt(l, p, now) : rs[Math.min(p.paidCount, l.count)].at}
          showNow={active}
          released={st === "PaidOff"}
          ended={st === "Foreclosed" || st === "Cancelled"}
          endText={settleEv ? "Item went back to the seller" : undefined}
        />
      </section>

      {st === "PaidOff" && (
        <Outcome tone="done" title="Paid off">
          All {l.count + 1} payments are in. The item now belongs to <AddressLink a={p.buyer} />.
        </Outcome>
      )}
      {settleEv && (
        <Outcome tone="ended" title={st === "Cancelled" ? "Cancelled" : "Ended after a missed payment"}>
          {tok(settleEv.refund ?? 0n)} went back to the buyer and {tok(settleEv.restock ?? 0n)} to the seller as the{" "}
          <Tip tip="Set by the seller per listing (at most 20%), and never more than what was paid.">restock fee</Tip>. The item went back to the seller.
        </Outcome>
      )}
      {stopped && (
        <Outcome tone="ended" title="Future payments stopped">
          The remaining signed payments are cancelled in the tUSD8 contract, so nobody can collect them. Unless payment {next?.k} is paid by hand, the plan ends when its window closes{next ? `, ${when(next.validBefore)}` : ""}, and {tok(refund)} comes back to the buyer.
        </Outcome>
      )}

      {buttons.length > 0 && (
        <section aria-labelledby="acts">
          <h2 id="acts" className="mb-4 text-xl font-semibold">
            What you can do
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {buttons.map((b) => (
              <div key={b.k} className="card p-4">
                <button className={`${b.style} w-full`} onClick={() => open(b.k)}>
                  {b.label}
                </button>
                <p className="mt-2 text-sm text-soft">{b.hint}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="hist">
        <h2 id="hist" className="text-xl font-semibold">
          History
        </h2>
        <p className="mb-4 mt-1 text-soft">Every change to this plan, read from the chain.</p>
        <Activity events={[...(ev.data || [])].reverse()} items={items} loading={ev.isLoading} showPlan={false} />
      </section>

      {sheet && (
        <Sheet open={!!sheet} onOpenChange={(v) => !v && setSheet(null)} locked={action.busy} title={okKey ? ACTS[sheet].done : ACTS[sheet].title}>
          {okKey ? (
            <div className="py-2 text-center">
              <SuccessMark />
              <p className="mt-6 text-soft">The plan page now shows the change.</p>
              <StepList steps={action.steps} />
              <button className="btn-primary mt-5" onClick={() => setSheet(null)}>
                Done
              </button>
            </div>
          ) : (
            <>
              <div className="text-[0.97rem]">{ACTS[sheet].body}</div>
              <StepList steps={action.steps} error={action.error} />
              <div className="mt-5 flex flex-wrap gap-2">
                <button className={ACTS[sheet].danger ? "btn-danger" : "btn-primary"} disabled={action.busy} onClick={go}>
                  {action.busy ? "Check your wallet" : ACTS[sheet].cta}
                </button>
                <button className="btn-quiet" disabled={action.busy} onClick={() => setSheet(null)}>
                  {sheet === "cancel" || sheet === "stop" ? "Keep paying" : "Not now"}
                </button>
              </div>
            </>
          )}
        </Sheet>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="card p-5">
      <p className="text-sm text-soft">{label}</p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

function Outcome({ tone, title, children }: { tone: "done" | "ended"; title: string; children: ReactNode }) {
  return (
    <section className={`rounded-lg border-l-4 p-5 ${tone === "done" ? "border-mint bg-mint/15" : "border-brick bg-brick/5"}`}>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1">{children}</p>
    </section>
  );
}

function RefundMath({ paid, restock, refund }: { paid: bigint; restock: bigint; refund: bigint }) {
  return (
    <dl className="rounded-md bg-line/5 p-4 text-sm">
      <div className="flex justify-between py-0.5">
        <dt>You've paid</dt>
        <dd className="font-bold">{units(paid)}</dd>
      </div>
      <div className="flex justify-between py-0.5">
        <dt>Restock fee to the seller</dt>
        <dd className="font-bold">− {units(restock)}</dd>
      </div>
      <div className="mt-1 flex justify-between border-t border-line/15 pt-1.5 font-display text-base">
        <dt className="font-semibold">Back to you</dt>
        <dd className="font-semibold">{units(refund)} tUSD8</dd>
      </div>
    </dl>
  );
}

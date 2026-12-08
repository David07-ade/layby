import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useApp } from "../app/AppContext";
import { useBalance, useItem, useNow, useSmartAccount } from "../app/queries";
import { useAction } from "../app/useAction";
import { rows, maxSigning } from "../lib/schedule";
import { duration, pct, planSummary, tok, statusLabel, when, units } from "../lib/format";
import { MIN_ACCOUNT_GAS } from "../lib/config";
import { plain } from "../lib/errors";
import type { Item } from "../lib/api/types";
import { Rail } from "../components/Rail";
import { KindGlyph } from "../components/Cards";
import { AddressLink, Empty, Money, Skeleton, Tip } from "../components/ui";
import { Sheet } from "../components/Sheet";
import { StepList } from "../components/StepList";
import { Success } from "../components/Success";

type Way = "wallet" | "account";

export function ItemPage() {
  const id = Number(useParams().id);
  const q = useItem(id);
  const now = useNow();
  const { me, connect, demo, api } = useApp();
  const bal = useBalance();
  const acct = useSmartAccount();
  const action = useAction();
  const [way, setWay] = useState<Way>("wallet");
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState<{ i: number; n: number; text: string } | null>(null);
  const [done, setDone] = useState<{ it: Item; start: number; txs: { text: string; hash: string }[]; how: Way } | null>(null);
  const [snapshot, setSnapshot] = useState<Item | null>(null);

  if (done) return <Success {...done} />;
  if (q.isLoading) return <Skeleton className="h-96" />;
  const it = snapshot || q.data;
  if (!it)
    return (
      <Empty title="This item doesn't exist" action={<Link className="btn-primary" to="/shop">Back to the shop</Link>}>
        There's no listing with number {String(id)}.
      </Empty>
    );
  if (it.status !== 1 && !snapshot)
    return (
      <Empty
        title={`${it.meta.name} isn't for sale any more`}
        action={
          <div className="flex justify-center gap-2">
            {it.plan.start ? (
              <Link className="btn-primary" to={`/plan/${it.id}`}>
                See the plan
              </Link>
            ) : null}
            <Link className="btn-quiet" to="/shop">
              Back to the shop
            </Link>
          </div>
        }
      >
        It's {statusLabel(it.status).toLowerCase()}.
      </Empty>
    );

  const l = it.listing;
  const rs = rows(l, null, now);
  const n = rs.length;
  const restock = (l.price * BigInt(l.restockBps)) / 10000n;
  const budget = maxSigning(l.interval);
  const budgetText = budget >= 120 ? `${Math.floor(budget / 60)} minutes` : `${budget} seconds`;
  const short = !!bal.data && bal.data.token < rs[0].amount;
  const a = acct.data;
  const free = a ? a.balance - a.committed : 0n;
  const acctProblem = !a
    ? null
    : !a.deployed
      ? "Create your smart account on the Account page first."
      : free < l.price
        ? `Your smart account needs ${tok(l.price)}${a.committed ? ` on top of the ${tok(a.committed)} your other plans still need` : ""}. Fund it on the Account page.`
        : a.gas < MIN_ACCOUNT_GAS
          ? "Your smart account needs at least 0.02 tQDAY so the collector can pay each instalment's network fee. Add some on the Account page."
          : null;

  const start = async () => {
    if (!me) return connect();
    setSnapshot(it);
    setProgress(null);
    action.reset();
    setOpen(true);
  };

  const go = async () => {
    if (way === "wallet") {
      let startAt = 0;
      const r = await action.run(async (L) => {
        startAt = (await api.checkoutWallet(L, it.id, (i, nn, text) => setProgress({ i, n: nn, text }))).start;
      });
      if (r.ok) {
        setOpen(false);
        setDone({ it, start: startAt, txs: r.txs, how: "wallet" });
      }
    } else {
      let startAt = 0;
      const r = await action.run(async (L) => {
        if (acctProblem) throw plain(acctProblem);
        startAt = (await api.checkoutAccount(L, it.id)).start;
      });
      if (r.ok) {
        setOpen(false);
        setDone({ it, start: startAt, txs: r.txs, how: "account" });
      }
    }
  };

  return (
    <div className="space-y-10">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link to="/shop" className="link text-soft">
          Shop
        </Link>
        <span className="px-2 text-soft" aria-hidden>
          /
        </span>
        <span aria-current="page">{it.meta.name}</span>
      </nav>

      <header className="grid grid-cols-1 gap-6 md:grid-cols-[1fr_auto] md:items-end">
        <div className="flex items-start gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-mint/30 text-sea">
            <KindGlyph kind={it.meta.kind} className="h-7 w-7" />
          </span>
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold md:text-4xl">{it.meta.name}</h1>
            <p className="mt-1 text-soft">
              {it.meta.kind}, sold by <AddressLink a={l.merchant} you={!!me && l.merchant.toLowerCase() === me.toLowerCase()} />
            </p>
          </div>
        </div>
        <div className="md:text-right">
          <Money v={l.price} size="xl" />
          <p className="text-sm text-soft">{planSummary(l)}</p>
        </div>
      </header>

      <section className="card p-6 md:p-8" aria-labelledby="sched">
        <div className="mb-8 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="sched" className="text-xl font-semibold">
            Your payments if you start now
          </h2>
          <p className="text-sm text-soft">Dates are set when you check out, from the chain's clock.</p>
        </div>
        <Rail rows={rs} progress={0} />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_1.1fr]">
        <section aria-labelledby="terms">
          <h2 id="terms" className="text-xl font-semibold">
            Before you start
          </h2>
          <ul className="mt-4 space-y-3 text-[0.97rem]">
            <li className="flex gap-3">
              <Dot />
              <span>Layby holds the item until the last payment, then sends it to you automatically.</span>
            </li>
            <li className="flex gap-3">
              <Dot />
              <span>
                Each payment has a{" "}
                <Tip tip={`Once a payment's day arrives, it can be taken for ${duration(l.grace)}. If it can't be taken by then, the plan ends.`}>grace period of {duration(l.grace)}</Tip>. Keep at least that payment's amount in your wallet when it's due.
              </span>
            </li>
            <li className="flex gap-3">
              <Dot />
              <span>
                Miss a window or cancel, and you get back what you paid minus a{" "}
                <Tip tip={`The seller keeps ${pct(l.restockBps)} of the price, at most ${tok(restock)}, and never more than you've paid. The item goes back to them.`}>
                  {pct(l.restockBps)} restock fee
                </Tip>
                .
              </span>
            </li>
            <li className="flex gap-3">
              <Dot />
              <span>
                Paying by wallet means {n}{" "}
                <Tip tip={`Each signature lets Layby take one payment, of one exact amount, only inside its own window. Sign all ${n} within ${budgetText} of starting, or the dates move and you'll be asked again. Nothing is charged until the last step.`}>
                  signatures
                </Tip>
                , then one transaction. You'll need a little tQDAY for the network fee.
              </span>
            </li>
            <li className="flex gap-3">
              <Dot />
              <span>
                Paying by smart account gives the collector a{" "}
                <Tip tip="A key that can make your smart account pay this plan's next instalment into Layby, and nothing else: one call per use, only inside the plan's dates, as many times as there are payments. You can revoke it any time.">
                  session key
                </Tip>{" "}
                for this plan only.
              </span>
            </li>
          </ul>
        </section>

        <section className="card p-6" aria-labelledby="pay">
          <h2 id="pay" className="text-xl font-semibold">
            How do you want to pay?
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-3" role="radiogroup" aria-label="Payment method">
            <WayOption
              on={way === "wallet"}
              onPick={() => setWay("wallet")}
              title="Wallet"
              badge={`${n} signatures`}
              body={`Sign each payment once, for its exact amount and day. No allowance is granted. The collector submits each one when it falls due.`}
            />
            <WayOption
              on={way === "account"}
              onPick={() => setWay("account")}
              title="Smart account"
              badge="1 transaction"
              body="One batch from your Layby smart account: approve this plan's total, start it, and give the collector a key that can only pay this plan."
            />
          </div>
          {me && bal.data && way === "wallet" && (
            <p className={`mt-4 text-sm ${short ? "font-bold text-brick" : "text-soft"}`}>
              You have {tok(bal.data.token)}.{short ? ` That's less than the ${tok(rs[0].amount)} due today. Top up first.` : ""}
            </p>
          )}
          {me && way === "account" && acctProblem && (
            <p className="mt-4 text-sm font-bold text-brick">
              {acctProblem}{" "}
              <Link className="link" to={`/account?for=${it.id}`}>
                Go to Account
              </Link>
            </p>
          )}
          <div className="mt-5 flex items-center justify-between gap-4 border-t border-line/10 pt-5">
            <div>
              <p className="text-sm text-soft">Today</p>
              <Money v={rs[0].amount} size="lg" />
            </div>
            <button className="btn-primary px-6" onClick={start} disabled={!!me && way === "account" && !!acctProblem}>
              {!me ? "Connect wallet to pay" : way === "wallet" ? `Sign ${n} payments` : "Start with smart account"}
            </button>
          </div>
          {demo && <p className="mt-3 text-xs text-soft">Demo: signatures and transactions are simulated.</p>}
        </section>
      </div>

      <Sheet
        open={open}
        onOpenChange={setOpen}
        locked={action.busy}
        wide
        title={way === "wallet" ? `Sign ${n} payments, then start` : "One transaction from your smart account"}
        description={
          way === "wallet"
            ? `Your wallet opens once per payment. Each prompt shows the amount and window. Finish within ${budgetText}.`
            : "Your wallet opens once. The batch does three things, and only these."
        }
      >
        {way === "wallet" ? (
          <ol className="space-y-2">
            {rs.map((r, idx) => {
              const i = idx + 1;
              const signedAll = action.steps.some((s) => s.kind === "tx");
              const st = progress == null ? "todo" : signedAll || i < progress.i ? "done" : i === progress.i ? (action.busy ? "active" : action.error ? "failed" : "done") : "todo";
              return (
                <li key={r.k} className={`flex items-center gap-3 rounded-md border px-3 py-2.5 ${st === "active" ? "border-sea bg-sea/5" : "border-line/10"}`}>
                  <StepDot state={st} n={i} />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{r.k === 0 ? "Down payment, taken at checkout" : `Payment ${r.k}, from ${when(r.validAfter)}`}</p>
                    <p className="text-xs text-soft">{r.k === 0 ? "Valid for the next hour" : `Can only be taken until ${when(r.validBefore)}`}</p>
                  </div>
                  <span className="font-display font-semibold">{units(r.amount)}</span>
                </li>
              );
            })}
            <li className="flex items-center gap-3 rounded-md border border-line/10 px-3 py-2.5">
              <StepDot state={action.steps.find((s) => s.kind === "tx")?.state === "done" ? "done" : action.steps.some((s) => s.kind === "tx") ? "active" : "todo"} n={n + 1} />
              <p className="font-bold">Start the plan (one transaction)</p>
            </li>
          </ol>
        ) : (
          <ol className="space-y-2">
            {[
              ["Approve Layby for this plan's total", `${tok(l.price)} more, added to what's already approved so your other plans keep theirs.`],
              ["Start the plan", `Takes the ${tok(rs[0].amount)} down payment now.`],
              ["Give the collector a key for this plan", `It can call payNext on plan ${it.id} only, at most ${l.count} times, until ${when(rs[rs.length - 1].validBefore)}.`],
            ].map(([t, b], i) => (
              <li key={t} className="flex gap-3 rounded-md border border-line/10 px-3 py-2.5">
                <StepDot state={action.steps.some((s) => s.state === "done") ? "done" : action.busy ? "active" : "todo"} n={i + 1} />
                <div>
                  <p className="font-bold">{t}</p>
                  <p className="text-sm text-soft">{b}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
        {progress && action.busy && <p className="mt-3 text-sm font-bold text-sea" aria-live="polite">{progress.text}</p>}
        <StepList steps={action.steps.filter((s) => s.kind !== "sign")} error={action.error} />
        <div className="mt-5 flex flex-wrap gap-2">
          <button className="btn-primary px-6" disabled={action.busy} onClick={go}>
            {action.busy ? "Check your wallet" : action.error ? "Try again" : way === "wallet" ? "Start signing" : "Confirm in wallet"}
          </button>
          <button className="btn-quiet" disabled={action.busy} onClick={() => setOpen(false)}>
            Not now
          </button>
        </div>
        <p className="mt-3 text-xs text-soft">Nothing is charged until the final transaction confirms. You can close your wallet prompt at any point.</p>
      </Sheet>
    </div>
  );
}

function Dot() {
  return <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-sea" aria-hidden />;
}

function StepDot({ state, n }: { state: string; n: number }) {
  if (state === "done")
    return (
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-mint text-[rgb(12_45_41)]" aria-label="Done">
        <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden>
          <path d="M5 10.5l3.2 3.2L15 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  if (state === "active")
    return (
      <span className="relative grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-sea text-sm font-bold text-sea" aria-label="Waiting for your wallet">
        <span className="pulse-ring absolute inset-0 rounded-full border-2 border-sea" aria-hidden />
        {n}
      </span>
    );
  if (state === "failed")
    return (
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brick text-sm font-bold text-white" aria-label="Stopped">
        {n}
      </span>
    );
  return <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-line/20 text-sm font-bold text-soft">{n}</span>;
}

function WayOption({ on, onPick, title, badge, body }: { on: boolean; onPick(): void; title: string; badge: string; body: string }) {
  return (
    <button role="radio" aria-checked={on} onClick={onPick} className={`flex w-full gap-3 rounded-md border-2 p-4 text-left transition-colors ${on ? "border-sea bg-sea/5" : "border-line/10 hover:border-line/25"}`}>
      <span className={`mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${on ? "border-sea" : "border-line/30"}`} aria-hidden>
        {on && <span className="h-2.5 w-2.5 rounded-full bg-sea" />}
      </span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-display text-lg font-semibold">{title}</span>
          <span className="rounded-full bg-line/10 px-2 py-0.5 text-xs font-bold text-soft">{badge}</span>
        </span>
        <span className="mt-1 block text-sm text-soft">{body}</span>
      </span>
    </button>
  );
}

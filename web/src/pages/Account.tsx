import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { useApp } from "../app/AppContext";
import { useBalance, useItem, useSmartAccount } from "../app/queries";
import { useAction } from "../app/useAction";
import { MIN_ACCOUNT_GAS } from "../lib/config";
import { parseUnits, short, unitsShort, units, when, tok } from "../lib/format";
import { topUpDefault } from "../lib/txplan";
import type { SessionRow } from "../lib/api/types";
import { AddressLink, CopyButton, Empty, Money, PageHead, Skeleton, Tip } from "../components/ui";
import { StepList } from "../components/StepList";
import { Sheet } from "../components/Sheet";

export function AccountPage() {
  const { me, connect, api } = useApp();
  const acct = useSmartAccount();
  const bal = useBalance();
  const action = useAction();
  // "?for=<item id>" comes from checkout: suggest what that plan still needs
  const [params] = useSearchParams();
  const forId = Number(params.get("for") || 0);
  const forItem = useItem(forId);
  const [amount, setAmount] = useState("");
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    // suggest an amount once the balances are known, unless the visitor has typed one
    if (touched || !bal.data || !acct.data) return;
    if (forId && forItem.isLoading) return;
    const v = topUpDefault(bal.data.token, forItem.data?.listing.price ?? null, acct.data.balance);
    setAmount(v > 0n ? units(v).replace(/,/g, "") : "");
  }, [touched, bal.data, acct.data, forId, forItem.isLoading, forItem.data]);
  const [gas, setGas] = useState("0.05");
  const [revoke, setRevoke] = useState<SessionRow | null>(null);
  const [qr, setQr] = useState(false);

  const intro = (
    <PageHead
      title="Smart account"
      sub={
        <>
          An optional way to pay. Your smart account holds tUSD8 for your plans and gives the collector a separate{" "}
          <Tip tip="A key scoped to one plan: it can only call payNext on that plan, once per use, inside the plan's dates. You can revoke it any time.">key per plan</Tip>. You can revoke each one at any time.
        </>
      }
    />
  );

  if (!me)
    return (
      <div>
        {intro}
        <Empty title="Connect to see your smart account" action={<button className="btn-primary" onClick={connect}>Connect wallet</button>}>
          Its address is fixed for your wallet, so you can see it before it exists.
        </Empty>
      </div>
    );
  if (acct.isLoading || !acct.data)
    return (
      <div>
        {intro}
        <Skeleton className="h-64" />
      </div>
    );

  const a = acct.data;
  const wallet = bal.data?.token ?? 0n;
  const lowGas = a.gas < MIN_ACCOUNT_GAS;
  const active = a.sessions.filter((s) => s.active);
  const past = a.sessions.filter((s) => !s.active);

  let fundErr: string | null = null;
  try {
    const v = amount.trim() ? parseUnits(amount, 6) : 0n;
    if (amount.trim() && v <= 0n) fundErr = "Enter an amount above zero.";
    else if (bal.data && v > wallet) fundErr = `That's more than the ${tok(wallet)} in your wallet.`;
  } catch (e) {
    fundErr = (e as Error).message;
  }
  const fund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fundErr || !amount.trim()) return;
    await action.run(async (L) => api.fundAccount(L, a.address, parseUnits(amount, 6)), { done: "tUSD8 added to your smart account" });
  };
  const fundGas = async (e: React.FormEvent) => {
    e.preventDefault();
    await action.run(async (L) => api.fundGas(L, a.address, parseUnits(gas, 18)), { done: "tQDAY added for fees" });
  };

  return (
    <div className="space-y-8">
      {intro}

      <section className="card grid grid-cols-1 gap-6 p-6 md:grid-cols-[1fr_auto]" aria-label="Smart account">
        <div>
          <p className="text-sm text-soft">Address</p>
          <p className="mt-1 flex flex-wrap items-center gap-2">
            <AddressLink a={a.address} className="inline-flex min-h-[40px] items-center" />
            <CopyButton text={a.address} label="Copy" />
            <button className="btn-quiet btn-sm" onClick={() => setQr(true)}>
              Show QR
            </button>
          </p>
          <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3">
            <div>
              <p className="text-sm text-soft">tUSD8 in the account</p>
              {a.deployed ? <Money v={a.balance} size="lg" /> : <p className="font-display text-lg font-semibold">Not created yet</p>}
            </div>
            <div>
              <p className="text-sm text-soft">
                <Tip tip="tUSD8 your running smart-account plans still need. It has to stay in the account for the collector.">Committed to plans</Tip>
              </p>
              <Money v={a.committed} size="lg" />
            </div>
            <div>
              <p className="text-sm text-soft">tQDAY for fees</p>
              <p className={`font-display text-2xl font-semibold ${a.deployed && lowGas ? "text-brick" : ""}`}>{a.deployed ? unitsShort(a.gas, 18) : "0.00"}</p>
            </div>
          </div>
        </div>
        <div className="text-sm text-soft md:max-w-[15rem] md:border-l md:border-line/10 md:pl-6">
          <p>In your wallet</p>
          {bal.data ? <Money v={bal.data.token} size="md" /> : <Skeleton className="h-6 w-24" />}
          <p className="mt-3">When the collector pays an instalment from this account, the account pays that transaction's network fee itself.</p>
        </div>
      </section>

      {!a.deployed ? (
        <section className="card p-6">
          <h2 className="text-xl font-semibold">Create your smart account</h2>
          <p className="mt-1 text-soft">One transaction. You own it with this wallet; nobody else can move its funds.</p>
          <button className="btn-primary mt-4" disabled={action.busy} onClick={() => action.run((L) => api.createAccount(L), { done: "Smart account created" })}>
            Create smart account
          </button>
          <StepList steps={action.steps} error={action.error} />
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <form className="card p-6" onSubmit={fund} noValidate>
            <h2 className="text-xl font-semibold">Add tUSD8</h2>
            <p className="mt-1 text-sm text-soft">Move tUSD8 from your wallet. A plan paid from the account needs its full price there at checkout.</p>
            <label className="mt-4 block">
              <span className="label">Amount in tUSD8</span>
              <input
                className="field"
                inputMode="decimal"
                value={amount}
                aria-invalid={!!fundErr}
                onChange={(e) => {
                  setTouched(true);
                  setAmount(e.target.value);
                }}
              />
            </label>
            <p className={`mt-1.5 text-sm ${fundErr ? "font-bold text-brick" : "text-soft"}`} role={fundErr ? "alert" : undefined}>
              {fundErr || (bal.data ? `Your wallet has ${tok(wallet)}.` : " ")}{" "}
              {bal.data && wallet > 0n && (
                <button
                  type="button"
                  className="link inline-flex min-h-[40px] items-center font-bold text-sea"
                  onClick={() => {
                    setTouched(true);
                    setAmount(units(wallet).replace(/,/g, ""));
                  }}
                >
                  Use all of it
                </button>
              )}
            </p>
            <button className="btn-primary mt-3" type="submit" disabled={action.busy || !!fundErr || !amount.trim()}>
              Add tUSD8
            </button>
          </form>
          <form className="card p-6" onSubmit={fundGas} noValidate>
            <h2 className="text-xl font-semibold">Add tQDAY for fees</h2>
            <p className={`mt-1 text-sm ${lowGas ? "font-bold text-brick" : "text-soft"}`}>
              {lowGas ? "Below 0.02 tQDAY: the collector may not be able to pay your next instalment. " : ""}About 0.05 tQDAY covers many payments.
            </p>
            <label className="mt-4 block">
              <span className="label">Amount in tQDAY</span>
              <input className="field" inputMode="decimal" value={gas} onChange={(e) => setGas(e.target.value)} />
            </label>
            <button className={`${lowGas ? "btn-primary" : "btn-quiet"} mt-4`} type="submit" disabled={action.busy}>
              Add tQDAY
            </button>
          </form>
          <div className="md:col-span-2">
            <StepList steps={action.steps} error={action.error} />
          </div>
        </div>
      )}

      <section aria-labelledby="keys">
        <h2 id="keys" className="text-xl font-semibold">
          Collector keys
        </h2>
        <p className="mb-4 mt-1 text-soft">One per plan you started from this account. Each can only pay that plan's next instalment into Layby.</p>
        {!a.sessions.length ? (
          <Empty title="No keys yet">The collector gets one when you start a plan with your smart account.</Empty>
        ) : (
          <ul className="space-y-3">
            {[...active, ...past].map((s) => (
              <li key={`${s.key}-${s.planId}`} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-display font-semibold">
                    <Link className="link" to={`/plan/${s.planId}`}>
                      Plan {s.planId}
                    </Link>
                    : pays this plan's instalments only
                  </p>
                  <p className="text-sm text-soft">
                    Key {short(s.key)}.{" "}
                    {s.active
                      ? `${s.session.usesLeft} payment${s.session.usesLeft === 1 ? "" : "s"} left, ${s.session.validUntil === 0 ? "no end date" : `valid until ${when(s.session.validUntil)}`}.`
                      : s.session.usesLeft === 0
                        ? "Used up or revoked."
                        : `Expired ${when(s.session.validUntil)}.`}
                  </p>
                </div>
                {s.active ? (
                  <button className="btn-danger-quiet btn-sm shrink-0" onClick={() => (action.reset(), setRevoke(s))} aria-label={`Revoke the collector's key for plan ${s.planId}`}>
                    Revoke
                  </button>
                ) : (
                  <span className="shrink-0 rounded-full bg-line/10 px-2.5 py-0.5 text-xs font-bold text-soft">Ended</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Sheet open={!!revoke} onOpenChange={(v) => !v && setRevoke(null)} locked={action.busy} title={`Revoke the key for plan ${revoke?.planId}?`}>
        <p>The collector can then no longer pay plan {revoke?.planId} from this account. Your other plans keep their own keys. Pay each instalment yourself from the plan page, or the plan ends when the next window closes, with the same refund as cancelling.</p>
        <StepList steps={action.steps} error={action.error} />
        <div className="mt-5 flex gap-2">
          <button
            className="btn-danger"
            disabled={action.busy}
            onClick={async () => {
              const r = await action.run((L) => api.revokeSession(L, a.address, revoke!.key, revoke!.planId), { done: `Key for plan ${revoke!.planId} revoked` });
              if (r.ok) setRevoke(null);
            }}
          >
            {action.busy ? "Check your wallet" : "Revoke the key"}
          </button>
          <button className="btn-quiet" disabled={action.busy} onClick={() => setRevoke(null)}>
            Keep it
          </button>
        </div>
      </Sheet>

      <Sheet open={qr} onOpenChange={setQr} title="Send to your smart account" description={`Only send test tokens on Aevum testnet. ${tok(a.committed)} is committed to running plans.`}>
        <div className="flex flex-col items-center gap-3">
          <div className="rounded-lg bg-white p-4">
            <QRCodeSVG value={a.address} size={196} fgColor="#0C2D29" bgColor="#FFFFFF" />
          </div>
          <p className="break-all text-center font-bold">{a.address}</p>
          <CopyButton text={a.address} />
        </div>
      </Sheet>
    </div>
  );
}

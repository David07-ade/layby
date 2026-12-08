import { useState } from "react";
import { Link } from "react-router-dom";
import { Code, DocShell, H2, H3, LearnHead, P, Table, type TocItem } from "../components/Learn";
import { amountOf, refundOf } from "../lib/schedule";
import { parseUnits, units } from "../lib/format";

const TOC: TocItem[] = [
  { id: "states", t: "States" },
  { id: "schedule", t: "Schedule" },
  { id: "windows", t: "Windows and timing" },
  { id: "fees", t: "Fees" },
  { id: "refunds", t: "Refunds and restock" },
  { id: "limits", t: "Limits" },
  { id: "safety", t: "Safety model" },
  { id: "constraints", t: "Known constraints" },
];

const STATES: { s: string; n: number; d: string; end?: boolean }[] = [
  { s: "Listed", n: 1, d: "For sale. The item is already in escrow." },
  { s: "Active", n: 2, d: "A plan is running." },
  { s: "PaidOff", n: 3, d: "Last payment made. Item with the buyer.", end: true },
  { s: "Foreclosed", n: 4, d: "A window closed unpaid. Settled.", end: true },
  { s: "Cancelled", n: 5, d: "The buyer cancelled. Settled.", end: true },
  { s: "Delisted", n: 6, d: "The seller withdrew it before anyone bought it.", end: true },
];

/** The state machine as boxes and arrows; a table carries the same facts for screen readers. */
function StateDiagram() {
  const box = "rounded-md border px-3 py-2 text-center";
  return (
    <div className="my-6 rounded-lg border border-line/[.12] bg-surface p-4 md:p-6" aria-hidden>
      <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[1fr_auto_1fr_auto_1.4fr]">
        <div className={`${box} border-sea/40`}>
          <p className="font-display font-semibold">Listed</p>
          <p className="text-xs text-soft">list()</p>
        </div>
        <Arrow label="checkout" />
        <div className={`${box} border-sea bg-sea/5`}>
          <p className="font-display font-semibold">Active</p>
          <p className="text-xs text-soft">collect / payNext, not last</p>
        </div>
        <Arrow label="settles" />
        <div className="grid grid-cols-1 gap-2">
          <div className={`${box} border-mint bg-mint/15`}>
            <p className="font-display font-semibold">PaidOff</p>
            <p className="text-xs text-soft">last payment</p>
          </div>
          <div className={`${box} border-brick/40`}>
            <p className="font-display font-semibold">Foreclosed</p>
            <p className="text-xs text-soft">foreclose() after validBefore</p>
          </div>
          <div className={`${box} border-line/20`}>
            <p className="font-display font-semibold">Cancelled</p>
            <p className="text-xs text-soft">cancel() by the buyer</p>
          </div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_1fr_auto_1.4fr]">
        <div className="flex flex-col items-center gap-1 text-xs text-soft">
          <span className="h-4 w-px bg-line/25" />
          delist()
          <span className={`${box} w-full border-line/20 text-sm text-ink`}>
            <span className="font-display font-semibold">Delisted</span>
          </span>
        </div>
      </div>
    </div>
  );
}

function Arrow({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-1 text-xs font-bold text-soft sm:flex-col">
      <span className="sm:hidden">↓</span>
      <span>{label}</span>
      <svg viewBox="0 0 40 10" className="hidden h-2.5 w-10 sm:block">
        <path d="M0 5h36M31 1l5 4-5 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

/** Try the settlement maths with your own numbers. Same formula as Layby._unwind. */
function RefundCalc() {
  const [price, setPrice] = useState("20");
  const [down, setDown] = useState("25");
  const [count, setCount] = useState("3");
  const [paidK, setPaidK] = useState("1");
  const [restock, setRestock] = useState("10");
  let out: { paid: bigint; refund: bigint; restock: bigint } | null = null;
  try {
    const l = { price: parseUnits(price, 6), downBps: Math.round(Number(down) * 100), count: Math.round(Number(count)), restockBps: Math.round(Number(restock) * 100) };
    const k = Math.round(Number(paidK));
    if (l.price > 0n && l.count >= 1 && l.count <= 12 && l.downBps >= 0 && l.downBps <= 10000 && l.restockBps >= 0 && l.restockBps <= 2000 && k >= 0 && k < l.count) {
      let paid = 0n;
      for (let i = 0; i <= k; i++) paid += amountOf(l, i);
      out = refundOf(l, paid);
    }
  } catch {
    out = null;
  }
  const field = (label: string, v: string, set: (x: string) => void, hint: string) => (
    <label className="min-w-0">
      <span className="label">{label}</span>
      <input className="field" inputMode="decimal" value={v} onChange={(e) => set(e.target.value)} aria-describedby={undefined} />
      <span className="mt-1 block text-xs text-soft">{hint}</span>
    </label>
  );
  return (
    <div className="card my-6 p-5 md:p-6">
      <p className="font-display text-lg font-semibold">Try it</p>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {field("Price, tUSD8", price, setPrice, "More than 0")}
        {field("Down %", down, setDown, "0 to 100")}
        {field("Instalments", count, setCount, "1 to 12")}
        {field("Instalments paid", paidK, setPaidK, "Before the miss")}
        {field("Restock %", restock, setRestock, "0 to 20")}
      </div>
      <div className="mt-5 border-t border-line/10 pt-4" aria-live="polite">
        {out ? (
          <dl className="grid grid-cols-3 gap-3">
            <div>
              <dt className="text-sm text-soft">Paid in</dt>
              <dd className="font-display text-xl font-semibold">{units(out.paid)}</dd>
            </div>
            <div>
              <dt className="text-sm text-soft">Back to the buyer</dt>
              <dd className="font-display text-xl font-semibold text-sea">{units(out.refund)}</dd>
            </div>
            <div>
              <dt className="text-sm text-soft">Seller keeps</dt>
              <dd className="font-display text-xl font-semibold">{units(out.restock)}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm font-bold text-brick" role="alert">
            Those numbers are outside what Layby allows. Instalments paid must be fewer than the instalments.
          </p>
        )}
      </div>
    </div>
  );
}

const SCHEDULE = `
down       = price × downBps / 10000                      k = 0
each       = (price − down) / count                       k = 1 … count − 1
last       = each + (price − down − each × count)         k = count, takes the rounding dust

window(0)  = (0, start + 3600)
window(k)  = (start + k × interval, start + k × interval + grace)
nonce(k)   = keccak256(abi.encode(chainid, layby, id, k))
`;

export function Spec() {
  return (
    <div>
      <LearnHead
        title="Protocol spec"
        sub={
          <>
            The rules the Layby contract enforces: states, payment windows, fees, refunds and what each key can do. Every number here comes from <code className="text-base">contracts/Layby.sol</code> and <code className="text-base">contracts/aa/LaybyAccount.sol</code>. For code, see the <Link className="link text-sea" to="/docs">docs</Link>.
          </>
        }
      />
      <DocShell toc={TOC}>
        <H2 id="states">States</H2>
        <P>
          Each item id has one status, and <code>status(id)</code> is the single source of truth. The plan id is the listing id: one item, at most one plan. Ids start at 1.
        </P>
        <StateDiagram />
        <Table
          caption="States"
          head={["Status", "Value", "Meaning"]}
          rows={STATES.map((x) => [<span className="font-bold">{x.s}</span>, x.n, <span className="text-soft">{x.d}{x.end ? " Final." : ""}</span>])}
        />
        <P>
          A plan has a mode. <strong>Auth</strong> (wallet plans) stores one EIP-3009 signature per instalment and anyone can call <code>collect(id)</code> to redeem the next one. <strong>Pull</strong> (smart-account plans, or anyone who prefers an allowance) is paid with <code>payNext(id)</code>, which pulls from the caller.
        </P>

        <H2 id="schedule">Schedule</H2>
        <P>Amounts, windows and nonces are computed by the contract (amountOf, windowOf, nonceOf). The app reads them from the contract for every signature it asks for.</P>
        <Code title="schedule maths">{SCHEDULE}</Code>
        <P>Worked example from the tests: a price of 1.000001 tUSD8, 25% down and 3 instalments gives 0.25, then 0.25, 0.25 and 0.250001. The sum is exactly the price.</P>

        <H2 id="windows">Windows and timing</H2>
        <Table
          caption="When each call is allowed"
          head={["Call", "Allowed when"]}
          rows={[
            [<code>collect(id)</code>, <>validAfter(k) &lt; now &lt; validBefore(k), wallet plans, k = next unpaid</>],
            [<code>payNext(id)</code>, "now < validBefore(k), either mode; early payment is fine"],
            [<code>foreclose(id)</code>, "now ≥ validBefore(k) for the next unpaid k"],
            [<code>cancel(id)</code>, "any time while Active, buyer only"],
          ]}
        />
        <P>
          Because the grace period is at most the interval, windows never overlap: <code>validBefore(k) ≤ validAfter(k + 1)</code>. At every moment exactly one of "pay" or "foreclose" is possible, with no gap and no overlap.
        </P>
        <P>
          Checkout takes a <code>start</code> that must be within 300 seconds of the block time, and instalment 1 can't already be due. Everything uses chain time: the app and the collector measure their clock's skew to the latest block and correct for it. Aevum makes a block about every second.
        </P>

        <H2 id="fees">Fees</H2>
        <Table
          caption="Outcomes and payouts"
          head={["Outcome", "Item goes to", "Seller gets", "Fee recipient gets", "Buyer gets"]}
          rows={[
            ["PaidOff", "buyer", "price − fee", "fee = price × feeBps / 10000", "the item"],
            ["Foreclosed", "seller", "restock", "0", "paid − restock"],
            ["Cancelled", "seller", "restock", "0", "paid − restock"],
            ["Delisted", "seller", "0", "0", "n/a"],
          ]}
        />
        <P>
          The protocol fee is 1% (<code>feeBps = 100</code>), set in the constructor, immutable, and capped at 3% (<code>MAX_FEE_BPS = 300</code>). It's taken only when a plan is paid off. Buyers pay no protocol fee; network fees are paid in tQDAY.
        </P>

        <H2 id="refunds">Refunds and restock</H2>
        <Code title="settlement">{`restock = min(price × restockBps / 10000, paid)\nrefund  = paid − restock`}</Code>
        <P>
          The seller sets <code>restockBps</code> per listing, at most 2000 (20%), and it can't change once a plan starts. The restock fee is never more than the buyer has paid. Money a third party pays through <code>payNext</code> counts towards the buyer's plan and is refunded to the buyer, not the third party.
        </P>
        <RefundCalc />
        <H3>Solvency</H3>
        <P>
          Each plan's share of escrow is exactly its <code>paid</code>, which only grows by the amount transferred in the same call. Payoff pays out <code>(price − fee) + fee = price = paid</code>; foreclose and cancel pay out <code>restock + (paid − restock) = paid</code>. The tests check the contract's balance returns to zero. Settlement writes the final status before any external call.
        </P>

        <H2 id="limits">Limits</H2>
        <Table
          caption="Listing limits"
          head={["Parameter", "Rule", "Constant"]}
          rows={[
            [<code>count</code>, "1 to 12 instalments", <code>MAX_COUNT = 12</code>],
            [<code>interval</code>, "at least 60 s (the app's form asks for 120 s)", <code>MIN_INTERVAL = 60</code>],
            [<code>grace</code>, "more than 0, at most the interval", ""],
            [<code>downBps</code>, "at most 10000", ""],
            [<code>restockBps</code>, "at most 2000", <code>MAX_RESTOCK_BPS = 2000</code>],
            [<code>feeBps</code>, "at most 300, set once", <code>MAX_FEE_BPS = 300</code>],
            [<code>start</code>, "within 300 s of block time; start + interval > now", <code>START_SLACK = 300</code>],
            ["down payment window", "start + 3600", <code>DOWN_WINDOW = 3600</code>],
            ["NFT contract", "must be allowlisted by the owner", <code>nftAllowed</code>],
          ]}
        />

        <H2 id="safety">Safety model</H2>
        <P>
          No key that Layby or the collector holds can send a buyer's money anywhere but into Layby's escrow for that buyer's own plan. The worst a collector key can do is pay one plan's remaining instalments earlier than scheduled, never more than its remaining balance.
        </P>
        <Table
          caption="Keys and their limits"
          head={["Key or actor", "The most it can do", "What limits it"]}
          rows={[
            ["Buyer wallet", "Sign one authorisation per payment, cancel, revoke future authorisations, pay early.", "Each signature: one exact amount, payable only to Layby, only inside its window, with a nonce fixed per plan and payment. No open allowance."],
            ["Smart-account owner", "Everything on the account.", "It's the buyer's own key. The only allowance goes to the Layby contract, which pulls only from msg.sender through checkout and payNext."],
            ["Collector session key", "Make the account call payNext(planId), once per use, at most count times, inside the plan's dates.", "Exact target, selector and plan id; use count; time window enforced by the EntryPoint; gas caps (500k verification and call, 100k pre-verification); fee cap (10 gwei by default); no paymaster. Revocable per plan."],
            ["Collector wallet", "collect a due payment, foreclose after a window closes, pay gas for UserOperations.", "Holds no funds and no allowance. Anyone can call collect and foreclose, so it has no special power."],
            ["Seller", "List and delist its own unsold items, set the restock fee.", "Restock capped at 20% and fixed once a plan starts. Can't touch escrow or change a live plan."],
            ["Layby owner", "Allow or disallow NFT contracts for new listings.", "Can't move escrowed funds or items, change the fee or pause anything. renounceOwnership is disabled."],
          ]}
        />
        <H3>Further controls</H3>
        <ul className="my-3 list-disc space-y-1.5 pl-5">
          <li>Every signature is checked at checkout, before anything is stored.</li>
          <li>Nonces are keccak256(chainid, layby, id, k), so an authorisation can't be replayed on another plan, contract or chain.</li>
          <li>Every state-changing Layby function is nonReentrant. Outgoing items use transferFrom, so a recipient can't block settlement.</li>
          <li>Items only enter escrow through list; a stray safeTransferFrom to Layby is refused.</li>
          <li>Every step emits an event: Listed, Delisted, PlanStarted, Paid, PaidOff, Foreclosed, Cancelled, plus SessionAdded and SessionRevoked on the account.</li>
        </ul>

        <H2 id="constraints">Known constraints</H2>
        <ul className="my-3 list-disc space-y-1.5 pl-5">
          <li>Testnet only. tUSD8 and tQDAY have no value, and the contracts are unaudited.</li>
          <li>Aevum has no public bundler, paymaster or SDK yet, so the collector bundles its own UserOperations and smart accounts pay their own gas in tQDAY.</li>
          <li>A wallet plan with N instalments needs N + 1 signatures. The smart-account path needs one transaction.</li>
          <li>A failed session-key operation still uses one session use, which is why the collector simulates payNext first.</li>
          <li>A buyer that the token blacklists would block foreclose, because the refund transfer would revert. A pull-based refund would remove this.</li>
          <li>The RPC refuses log ranges over 1000 blocks, so history is read in chunks from the plan's start block.</li>
        </ul>
      </DocShell>
    </div>
  );
}

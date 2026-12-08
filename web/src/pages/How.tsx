import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Rail } from "../components/Rail";
import { LearnHead } from "../components/Learn";
import { Reveal } from "../components/ui";
import { rows, refundOf, nowAt } from "../lib/schedule";
import { units } from "../lib/format";

// Sample plans drawn with the same rail the app uses. 20 tUSD8, 25% down, 3 weekly payments, 10% restock:
// the numbers from the README's worked example.
const T = 1_000_000n;
const L = { price: 20n * T, downBps: 2500, count: 3, interval: 604800, grace: 259200, restockBps: 1000 };
const START = 1_800_000_000;
const W = 604800;

const WALLET_NOW = START + 2 * W - 86400;
const walletRows = rows(L, { start: START, status: 2, paidCount: 1 }, WALLET_NOW);
const accountRows = rows(L, { start: START, status: 3, paidCount: 3 }, START + 3 * W + 3600);
const missedRows = rows(L, { start: START, status: 4, paidCount: 1 }, START + 2 * W + 300000);
const paidBeforeMiss = walletRows[0].amount + walletRows[1].amount;
const settle = refundOf(L, paidBeforeMiss);

interface Step {
  t: string;
  b: ReactNode;
}

const WALLET: Step[] = [
  { t: "Pick an item and read its schedule", b: "The item page shows every payment before you start: the amount, the day it's taken and how long its window stays open." },
  {
    t: "Sign one permission per payment",
    b: (
      <>
        Your wallet opens once per payment. Each signature is an EIP-3009 authorisation on tUSD8 for one exact amount, payable only to the Layby contract, and only inside that payment's window. The app checks the token's signing details before the first prompt and stops if they don't match.
      </>
    ),
  },
  { t: "Start the plan with one transaction", b: "Layby checks every signature before it stores anything, so a bad one fails now rather than weeks later. Then it takes the down payment." },
  { t: "Each payment is collected on its day", b: "When a payment's window opens, the collector asks Layby to redeem that one signature. It can't be redeemed early, late, or by anyone but Layby. You can also pay early from the plan page." },
  { t: "The last payment releases the item", b: "In the same transaction, Layby sends you the item and pays the seller the price minus the 1% protocol fee." },
];

const ACCOUNT: Step[] = [
  { t: "Create and fund a smart account", b: "One per wallet, at an address known before it exists. Add the tUSD8 for the plan and at least 0.02 tQDAY: the account pays its own network fees." },
  {
    t: "Start with one transaction",
    b: "A single batch approves Layby for the plan's total (added to what other plans already have), starts the plan with the down payment, and gives the collector a session key for this plan only.",
  },
  {
    t: "The session key pays on the day",
    b: (
      <>
        On each payment day the collector signs a UserOperation with that key and sends it through the ERC-4337 EntryPoint v0.7 itself, because Aevum has no public bundler yet. The account only accepts it if it calls <code>payNext</code> on this plan, inside the plan's dates, with uses left, capped gas and no paymaster.
      </>
    ),
  },
  { t: "Revoke whenever you like", b: "Sessions are per plan. Revoking one key leaves your other plans running; you can still pay that plan yourself." },
  { t: "The item arrives in your smart account", b: "The last payment releases it to the account, the same way as a wallet plan." },
];

const MISSED: Step[] = [
  { t: "A payment can't be taken", b: "Your balance is too low, or you stopped future payments. The collect transaction reverts and nothing changes. The collector tries again until the window closes." },
  { t: "You can still pay until the window closes", b: "Top up and pay from the plan page at any point before the window ends. The plan carries on as normal." },
  {
    t: "When the window closes, anyone can settle",
    b: (
      <>
        Settling sends the item back to the seller. The seller keeps the restock fee, which is the smaller of the listing's restock percentage of the price and what you've paid. You get the rest back. No protocol fee is taken.
      </>
    ),
  },
  { t: "Cancelling works the same way", b: "Cancel at any time while the plan is running and it settles immediately, with the same refund maths." },
];

function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className="space-y-6">
      {steps.map((x, i) => (
        <li key={x.t} className="grid grid-cols-[2.5rem_1fr] gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-full border-2 border-sea/40 font-display font-semibold text-sea" aria-hidden>
            {i + 1}
          </span>
          <div className="pt-1.5">
            <h3 className="text-lg font-semibold">{x.t}</h3>
            <p className="prose-doc mt-1 text-soft">{x.b}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Flow({ id, title, intro, steps, visual, alt }: { id: string; title: string; intro: string; steps: Step[]; visual: ReactNode; alt?: boolean }) {
  return (
    <section aria-labelledby={id} className={`py-16 md:py-24 ${alt ? "border-y border-line/10 bg-surface/50" : ""}`}>
      <div className="wrap grid grid-cols-1 gap-10 lg:grid-cols-[1fr_1.15fr] lg:gap-16">
        <div>
          <Reveal>
            <h2 id={id} className="scroll-mt-24 text-2xl font-semibold md:text-3xl">
              {title}
            </h2>
            <p className="mt-2 max-w-xl text-soft">{intro}</p>
          </Reveal>
          <div className="mt-8">
            <Steps steps={steps} />
          </div>
        </div>
        <div className="lg:pt-2">
          <div className="lg:sticky lg:top-24">{visual}</div>
        </div>
      </div>
    </section>
  );
}

function Figure({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <Reveal>
      <figure className="card p-5 md:p-7">
        {children}
        <figcaption className="mt-5 border-t border-line/10 pt-3 text-sm text-soft">{caption}</figcaption>
      </figure>
    </Reveal>
  );
}

export function How() {
  return (
    <div>
      <div className="wrap pt-6 md:pt-10">
        <LearnHead
          title="How Layby works"
          sub={
            <>
              Three walk-throughs: paying from your wallet, paying from a smart account, and what happens when a payment is missed. The exact rules are in the <Link className="link text-sea" to="/spec">spec</Link>.
            </>
          }
        />
        <nav aria-label="Walk-throughs" className="-mt-4 flex flex-wrap gap-2">
          <a className="btn-quiet btn-sm" href="#wallet">
            Wallet plans
          </a>
          <a className="btn-quiet btn-sm" href="#account">
            Smart-account plans
          </a>
          <a className="btn-quiet btn-sm" href="#missed">
            Missed payments
          </a>
        </nav>
      </div>

      <Flow
        id="wallet"
        title="Paying from your wallet"
        intro="Sign each payment once, up front. Nothing is taken before its day, and no allowance is ever granted."
        steps={WALLET}
        visual={
          <Figure caption="A wallet plan for 20 tUSD8: the down payment and payment 1 are in, payment 2 is taken in a day.">
            <Rail rows={walletRows} progress={nowAt(L, { start: START }, WALLET_NOW)} showNow />
          </Figure>
        }
      />
      <Flow
        id="account"
        alt
        title="Paying from a smart account"
        intro="One transaction instead of one signature per payment. A key that can only pay this plan does the rest."
        steps={ACCOUNT}
        visual={
          <Figure caption="The same plan from a smart account, paid off by the collector's session key. The item went to the account with the last payment.">
            <Rail rows={accountRows} progress={1} released />
            <div className="mt-6 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                ["Approve", "Layby, for this plan's total"],
                ["Check out", "Down payment pulled now"],
                ["Add session", "payNext on this plan only"],
              ].map(([t, b], i) => (
                <div key={t} className="rounded-md border border-line/10 px-3 py-2.5">
                  <p className="text-xs font-bold text-soft">Call {i + 1} of 3</p>
                  <p className="font-display font-semibold">{t}</p>
                  <p className="text-sm text-soft">{b}</p>
                </div>
              ))}
            </div>
          </Figure>
        }
      />
      <Flow
        id="missed"
        title="When a payment is missed"
        intro="Nobody chases you and nothing is owed afterwards. The plan settles, and you get back what you paid minus the restock fee."
        steps={MISSED}
        visual={
          <Figure caption="The README's worked example: payment 2 failed, so the plan was settled after its window closed.">
            <Rail rows={missedRows} progress={missedRows[1].at} ended />
            <div className="mt-6">
              <p className="text-sm font-bold text-soft">Where the {units(paidBeforeMiss)} tUSD8 paid in goes</p>
              <div className="mt-2 flex h-9 overflow-hidden rounded-md text-sm font-bold">
                <div className="grid place-items-center bg-mint text-[rgb(12_45_41)]" style={{ width: `${Number((settle.refund * 100n) / paidBeforeMiss)}%` }}>
                  Back to you: {units(settle.refund)}
                </div>
                <div className="grid flex-1 place-items-center bg-line/10 text-ink">{units(settle.restock)}</div>
              </div>
              <p className="mt-2 text-sm text-soft">
                Restock fee: the smaller of 10% of the 20.00 price and what was paid, so {units(settle.restock)} tUSD8 to the seller, with the item.
              </p>
            </div>
          </Figure>
        }
      />
    </div>
  );
}

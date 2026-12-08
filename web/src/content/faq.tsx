import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { CFG } from "../lib/config";

// Every answer here is sourced from the README, docs/ARCHITECTURE.md and the contracts.
export interface QA {
  q: string;
  a: ReactNode;
  /** shown in the short list on the landing page */
  top?: boolean;
}

export const FAQ: QA[] = [
  {
    q: "Is this a loan?",
    top: true,
    a: (
      <>
        No. Layby is layaway: nobody lends you anything, and the item stays in escrow until it's paid for. Because nobody carries credit risk, there's no credit check, no KYC and no interest.
      </>
    ),
  },
  {
    q: "What happens if I miss a payment?",
    top: true,
    a: (
      <>
        Each payment can be taken during its own window, which stays open for the listing's grace period. If it's still unpaid when the window closes, anyone can settle the plan: the item goes back to the seller, and you get back everything you paid minus the seller's restock fee. No protocol fee is charged on a missed plan.
      </>
    ),
  },
  {
    q: "Can I cancel?",
    top: true,
    a: <>Yes, at any time while the plan is running. It settles the same way as a missed payment: you're refunded what you paid minus the restock fee, and the item goes back to the seller.</>,
  },
  {
    q: "What does it cost?",
    top: true,
    a: (
      <>
        Buyers pay the item's price and network fees in tQDAY, nothing more. Sellers pay a 1% protocol fee when a plan is paid off; it's fixed when the contract is deployed and the contract caps it at 3%. If a plan is cancelled or missed, the seller keeps a restock fee they set per listing: at most 20% of the price, and never more than you've paid.
      </>
    ),
  },
  {
    q: "What am I signing when I pay by wallet?",
    top: true,
    a: (
      <>
        One permission per payment (an EIP-3009 authorisation on tUSD8). Each one is for one exact amount, can only be paid to the Layby contract, and only inside that payment's window. There's no open allowance. A plan with a down payment and 4 instalments means 5 signatures, then one transaction to start the plan.
      </>
    ),
  },
  {
    q: "Wallet or smart account: which should I pick?",
    top: true,
    a: (
      <>
        A wallet plan needs one signature per payment, and you keep the money in your wallet until each payment's day. A smart-account plan needs a single transaction: it approves Layby, starts the plan and gives the collector a key that can only pay this plan. The smart account pays its own network fees in tQDAY, so keep at least 0.02 tQDAY in it. See <Link className="link text-sea" to="/how">how it works</Link>.
      </>
    ),
  },
  {
    q: "Can I pay early?",
    a: <>Yes. Open the plan and pay the next instalment any time before its window closes. Anyone can pay on your behalf too; the money counts towards your plan, and a refund always goes to you.</>,
  },
  {
    q: "Who takes the payments, and could they take more?",
    a: (
      <>
        A collector agent submits each payment when its window opens. It can't take more: its wallet only pays network fees, a wallet-plan payment can only move your money into Layby for this plan, and a smart-account key can only call <code>payNext</code> on this one plan, a set number of times, inside the plan's dates. If the collector stops, you can pay from the plan page, and anyone can collect a due payment.
      </>
    ),
  },
  {
    q: "How do I stop future payments?",
    a: (
      <>
        On a wallet plan, "Stop future payments" cancels your remaining signatures on the tUSD8 token itself. On a smart-account plan, revoke the collector's key for that plan from your account page. Either way, the next payment can't be collected, and the plan settles after its window: refund minus restock fee.
      </>
    ),
  },
  {
    q: "When do I get the item?",
    a: <>In the same transaction as your last payment. The seller handed it to the Layby contract when they listed it, so anything for sale can always be delivered.</>,
  },
  {
    q: "Is this real money?",
    a: (
      <>
        No. Layby runs on QDay's Aevum testnet (chain {CFG.chainId}). tUSD8 and tQDAY are test tokens with no value, and the contracts haven't been audited. Get both from the{" "}
        <a className="link text-sea" href={CFG.faucet} target="_blank" rel="noreferrer">
          Aevum faucet
        </a>
        .
      </>
    ),
  },
  {
    q: "Why do the dates come from the chain and not my clock?",
    a: <>Device clocks drift; the machine Layby was built on ran 68 seconds fast. The app, the collector and the contract all use the time of the latest Aevum block, so "due" means the same thing everywhere.</>,
  },
];

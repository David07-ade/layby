# Layby: pay in instalments for digital goods, on Aevum

Working name: **Layby**. The name is open to change.

Event: Aevum Builder Challenge #1 (QDay). Submissions close **2026-12-11 08:00 UTC**. The top 5 present live on 2026-12-15 at 06:00 UTC, and the user has confirmed they can attend.

## Why

Stablecoin checkout today is pay-in-full or nothing. Card shoppers expect "pay in 4". BNPL is a large, proven market, and nothing like it exists for stablecoins.

The Aevum field is crowded with agent spending-cap wallets, invoices, escrow, refunds, x402 metering and post-quantum co-signing. As of 2026-12-07, nobody has built instalment plans with automatic collection and the item held until it's paid off.

The judges weight originality at 20 points, and UX, platform integration, real-world utility and safety at 15 each.

## What it is

A merchant lists a digital item (a ticket, licence, course seat or game item) as an ERC-721 token, with a price and a plan, for example 25% now and then 3 weekly payments.

1. **Checkout.** The buyer pays the down payment and pre-signs every remaining instalment in one go.
2. **Holding.** The contract holds the item until the plan is paid off.
3. **Collection.** A collector agent submits each instalment when it's due.
4. **Paid off.** On the last payment the item goes to the buyer automatically.
5. **Default.** If a payment can't be collected by the end of its grace period, the plan defaults. The item goes back to the merchant, and the buyer gets back what they paid minus a restocking fee.
6. **Cancel.** The buyer can stop the plan at any time. A cancel is treated as a default.

## Goals

- One end-to-end flow on Aevum testnet: list → checkout → automatic instalments → paid off, plus a default → refund path. Every step is visible onchain, with explorer links in the UI.
- **Least privilege.** The buyer never grants an open allowance. Each authorisation covers one exact amount, paid to the plan contract only, valid only inside its due window, and cancellable.
- **Two ways to pay, built in parallel.**
  - **Track 1, wallet buyers:** pre-signed tUSD8 authorisations (EIP-3009).
  - **Track 2, smart-account buyers** (people or AI agents): an ERC-4337 v0.7 account with a scoped session key.
- A clean, mobile-friendly site with plain-language status and errors, a README that gets the judges full marks, and a strong demo.

## Non-goals (this build)

- "Get it now" BNPL with credit risk and a lender pool. That goes in the README as roadmap only.
- Physical goods and shipping.
- Credit scoring, KYC, fiat.
- A token. No tokens are issued or promised.

## Anti-goals

These would make it a failure even if it works.

- Any key held by us, or by the agent, that can move more than one due instalment.
- A demo that depends on unpublished QDay infrastructure. The core flow must work with plain wallets if Track 2 has problems.
- Looking like the dozens of other "agent spending cap" entries. The product is instalments, and the safety controls follow from it.

## Constraints and verified platform facts (checked onchain 2026-12-07)

- **Network:** chain 44005. RPC `https://rpc-test.qday.info`. Explorer `https://explorer-test.qday.info` (Blockscout; verify via its `/api`). Faucet `https://faucet.qday.info`. Gas is paid in tQDAY.
- **tUSD8:** `0x456569838f1d43009A91ebA4263147Afd7233483`, 6 decimals. It's a proxy with implementation `0xd6be…7597`, and the implementation's bytecode includes `receiveWithAuthorization`, `transferWithAuthorization`, `cancelAuthorization` and `permit`. EIP-712 domain version "2", the same as USDC's FiatToken v2.
- **ERC-4337:** EntryPoint v0.7 is deployed at the canonical `0x0000000071727De22E5E9d8BAf0edAc6f37da032`. QDay hasn't published a bundler URL, paymaster or SDK (their docs say Q1 2027). For Track 2 we do our own bundling (the collector calls `handleOps`), and our own tUSD8 paymaster is a stretch goal.
- **Rules:** all code is written during the build window. Public repo, MIT licence, borrowed snippets credited. All settlement happens on Aevum.

## Approaches considered

1. **Pre-signed EIP-3009 instalments (chosen as the core).** There's no allowance, and a compromised collector can only submit payments the buyer already agreed to, at their due time. It works with any wallet and uses tUSD8's native feature. Its gap is that it doesn't use smart accounts.
2. **ERC-4337 smart account with a session key (chosen, built in parallel as Track 2).** This is the most idiomatic for QDay, but bundler and paymaster are unpublished, so we run those parts ourselves.
3. **Allowance plus schedule rules (rejected).** It's the simplest, but it's what most entries do, and an approval for the full total is weaker on least privilege.

The user picked 1 and 2 together, in parallel. The core must not depend on 2.

## Design

### Contracts (Solidity, Hardhat)

**`Layby.sol`** is the core.

`list(nft, tokenId, price, downBps, count, interval, grace, restockBps)`
- The merchant lists an item. The NFT is moved into the contract when a plan starts. My call: it's moved at listing, so a listed item is always deliverable.

`checkout(listingId, auths[])`
- Pulls the down payment using an authorisation signed by the buyer.
- Stores the plan, and emits `PlanStarted` with every future instalment's signature in the event data. Signatures live in the logs, so the plan needs no database. Anyone can collect a due instalment, which keeps collection permissionless and resilient.
- Instalment *k* has amount `a_k`, `validAfter = start + k·interval` and `validBefore = validAfter + grace`. Its nonce is fixed as `keccak256(planId, k)`.

`collect(planId, k, sig)`
- Calls `tUSD8.receiveWithAuthorization(buyer → Layby, a_k, window, nonce, sig)`.
- Pays the merchant (minus the protocol fee) and records the payment.
- On the last payment, transfers the NFT to the buyer.
- Rejects anything out of order, not yet due, already paid, or on a closed plan.

`payManually(planId, k)`
- The buyer catches up during the grace period with a direct transfer, using permit or approve. This covers buyers who ran out of balance inside the signed window.

`default(planId)`
- Callable by anyone after an instalment's grace period has passed unpaid.
- The NFT goes back to the merchant. The buyer is refunded `paid − restock fee`. The merchant keeps the restock fee.

`cancel(planId)`
- Buyer only. Treated as an immediate default.
- The UI also offers to call `cancelAuthorization` on the token for the remaining nonces, as a second safeguard.

**Money flow.** The merchant is paid as each instalment lands. The refund on default has to be covered, so the contract holds the amount still owed back until the plan settles.

My call: everything stays in escrow in Layby until the plan is paid off or defaults. Then it pays out in one step: the merchant gets the price minus the protocol fee (paid off), or the restock fee (default). This is simpler and always solvent.

**Protocol fee:** 1% of the price, taken from the merchant on payoff. The cap is 3%.

**`DemoPass.sol`** is a simple ERC-721 that the demo merchant mints (for example "Lagos Tech Fest pass").

**Track 2: `LaybyAccount.sol` + `SessionKeyValidator`** (ERC-4337 v0.7)
- A minimal smart account owned by an EOA or passkey. A session key is valid only when all of these hold:
  - target = Layby
  - selector = `payFromAccount(planId, k)`
  - amount ≤ the instalment amount for that plan
  - inside `validAfter`/`validUntil`
  - fewer than N uses
- The account owner can revoke it instantly.
- The collector holds the session key and submits UserOperations through `EntryPoint.handleOps` itself.
- **Stretch:** `TUSD8Paymaster`, which charges gas in tUSD8 at a fixed testnet rate.

### Collector agent (Node, ethers v6)

- Rebuilds every plan from `PlanStarted` and `Collected` logs. It reads in chunks, because RPCs limit the log range.
- Submits due instalments: EIP-3009 for Track 1, UserOps for Track 2. Then it waits for confirmation and retries with backoff on RPC errors.
- Calling it twice is safe, because nonces and the contract refuse double payment.
- Calls `default` after grace runs out.
- Logs every action and runs as a long-lived process, locally and in the demo. A hosted deployment is my call to settle at build time.
- **Its key holds no funds or powers beyond paying gas.**

### Site (static HTML + JS + ethers v6, Vercel)

- **Merchant:** list an item, see plans, see earnings.
- **Checkout:** a plan picker with a clear schedule, then the wallet signatures, then a confirmation.
  - Each EIP-3009 authorisation is its own EIP-712 signature, so "pay in 4" means 4 wallet prompts. A progress strip says "signature 2 of 4: payment due 14 Dec, 12.50 tUSD8", so each prompt is readable.
  - Track 2 needs one session-key grant instead.
- **Buyer dashboard:**
  - every plan with a schedule timeline and per-payment status (upcoming / collected tx / failed / in grace)
  - a "pay now" catch-up button
  - "cancel plan" and "stop future payments"
  - explorer links throughout
- **Audit page:** the full onchain event history for any plan.
- Plain-language errors, for example "Not enough tUSD8 for this payment. You have until 14:05 to top up." Responsive down to phone width.
- **Demo mode:** the merchant can set minute-long intervals, so a full plan runs inside the demo.

### Testing

- Contract tests: happy path, early collect, double collect, out of order, wrong signer, cancelled authorisation, default and refund amounts, cancel, fee cap.
- Session-key tests: wrong target, wrong selector, over cap, expired, revoked, out of uses.
- Collector unit tests: retry/backoff and idempotence.
- One script that runs a real plan end to end on Aevum testnet and prints the tx hashes for the README.

### Docs and submission

- **README:**
  - a mermaid architecture diagram and per-flow sequence diagrams
  - env vars, testnet addresses (verified on Blockscout) and step-by-step reproduction
  - how each platform piece is used (EIP-3009 on tUSD8, EntryPoint v0.7, session keys), with code examples
  - known limits: no public bundler or paymaster yet, and testnet only
  - roadmap: lender pool for pay-now, x402 checkout, mainnet
- **Submission:** public GitHub repo (pushed only with the user's OK), the DoraHacks submission and a demo video.

## Left to the builder

File layout, styling within the brief, exact copy, collector hosting, and whether the stretch paymaster fits the time.

## Calls I made (the user may override)

- The working name "Layby".
- Hardhat over Foundry (Foundry isn't installed, and the Luckwire setup is proven).
- Escrow until the plan settles, instead of streaming payouts to the merchant.
- Signatures carried in event logs, with no database.
- The NFT moves into escrow at listing.
- A 1% protocol fee, capped at 3%.
- A 10% default restocking fee, set by the merchant per listing.
- A demo merchant selling an event pass.

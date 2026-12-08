# DoraHacks build: Layby

## Name of your Build
Layby

## Brief description
Pay in parts for digital items on Aevum: tUSD8 instalment plans where every payment is pre-signed for its exact amount and day, and the item stays in escrow until the last one.

## Tags
Payments, Stablecoin, tUSD8, Account Abstraction, ERC-4337, EIP-3009, Session Keys, BNPL, Escrow, Aevum

## Links
- GitHub Repo: https://github.com/David07-ade/layby
- Website: https://layby-pay.vercel.app
- Video: (add the YouTube or Drive link once uploaded)
- X: (optional)

## Team Info
Solo builder.

---

## Description (paste into the editor)

### The problem

Stablecoin checkout is pay-in-full or nothing. Card shoppers expect "pay in 4", and buy-now-pay-later is a large, proven market, but there is nothing like it for stablecoins. Building it the obvious way means giving a merchant or an app an open allowance on your wallet, which is exactly the kind of permission people get drained through.

### What Layby does

Layby is layaway for digital items (event passes, software licences, course seats), paid in tUSD8 on Aevum.

1. A merchant lists an item and a plan, for example 25% today and three more payments a week apart. The item moves into the Layby contract's escrow when it's listed, so anything for sale can always be delivered.
2. At checkout the buyer pays the first part and pre-signs every remaining payment. Each signature is an EIP-3009 `ReceiveWithAuthorization` for one exact amount, payable only to the Layby contract, and valid only inside that payment's own time window. There is no open allowance.
3. A collector agent submits each signed payment when its window opens. On the last payment the item goes to the buyer automatically.
4. If a payment can't be collected by the end of its grace period, the plan ends: the item goes back to the merchant and the buyer gets back what they paid minus the merchant's restocking fee (10% by default, capped at 20%). The buyer can cancel at any time on the same terms, pay early, or stop all future payments by cancelling their remaining signatures in the token itself.

Nobody lends anyone money, so there is no credit check and no interest.

### Two ways to pay

- **Wallet:** any wallet (Rabby, MetaMask, OKX) signs one authorisation per payment. Works with a plain EOA, no setup.
- **Smart account:** an ERC-4337 v0.7 account (our own `LaybyAccount`, deployed per user by a factory) gives the collector a session key scoped to one plan: it can only call `Layby.payNext(planId)`, only between the plan's start and end, only as many times as there are payments, with hard caps on gas, fee and no paymaster. The owner can revoke it per plan, instantly. The collector bundles these UserOperations itself through Aevum's canonical EntryPoint v0.7.

### Safety and controls

- No key we hold can move more than the payment currently due. The collector's key only pays gas.
- Every signature covers one amount, one recipient, one time window. Nonces are deterministic per plan and payment, so nothing can be replayed.
- Session keys are least-privilege: target, selector, plan id, time window, use count, gas limits, fee cap, paymaster banned, per-plan revocation.
- Plans can't start already overdue, only allow-listed NFT contracts can be listed, stray NFT transfers are refused, ownership can't be renounced, and every function that moves tokens or items is `nonReentrant`.
- Every step is an onchain event; the app shows the full history of each plan with explorer links.

### Live on Aevum testnet (chain 44005), verified source

- Layby: `0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5`
- LaybyAccountFactory: `0x1239cc4382e2Ece1b0e72e91C31917168374Ef5e`
- DemoPass (demo ERC-721): `0x9Dc410FA7698cE593837B484f60E295612E269D3`
- Settles in tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483`, smart accounts via EntryPoint v0.7 `0x0000000071727De22E5E9d8BAf0edAc6f37da032`

Proof of live execution (all in the repo's `deployments/` folder with explorer links):
- Scripted runs: a wallet plan paid off, a missed payment foreclosed with refund, a smart-account plan paid off by session-key UserOps.
- A browser test that drove the real app with a wallet against Aevum: list, checkout, automatic collection to payoff, pay early then cancel, stop future payments, smart account create / fund / one-click checkout / revoke. 5 scenarios, 47 transactions, none failed.

### The app

- Dashboard: balances, receive QR, next-payment countdown, active plans, activity feed with filters.
- Shop and checkout: the whole schedule up front, a step-by-step signing drawer, success screen with receipt and QR.
- Plan page: timeline, receipts, pay now, cancel, stop future payments, revoke the collector's key, full onchain history.
- Sell: mint a demo pass and list it with a plan; earnings.
- How it works, FAQ, developer docs (addresses, ABI, viem examples) and the protocol spec are in the app.
- Demo mode (`?demo=1`) shows every screen without a wallet.

### Business model

A 1% protocol fee on each completed plan (hard-capped at 3% in the contract). Merchants set their own restocking fee for defaults. Roadmap: a lender pool so buyers can get the item on day one ("pay now, own now" BNPL), our own tUSD8 paymaster so buyers never need gas, x402 checkout for agent buyers, QDay's SDK session keys once published, and mainnet.

### Tech stack

- Solidity 0.8.24, OpenZeppelin 5, Hardhat; 50 contract tests plus fork tests against real tUSD8 and the real EntryPoint.
- Collector: Node + ethers v6; runs on GitHub Actions; tracks pending transactions, retries safely, uses chain time.
- Web: React, Vite, TypeScript, Tailwind, wagmi + viem, Framer Motion.
- Aevum platform pieces used: tUSD8's native EIP-3009 and permit, the canonical EntryPoint v0.7, session-key smart accounts, Blockscout verification.

### Hackathon requirements

- Open source (MIT): https://github.com/David07-ade/layby
- Aevum integration: contracts deployed and verified on Aevum testnet, all settlement in tUSD8 on Aevum.
- Live deployment: https://layby-pay.vercel.app
- Documentation: README with architecture and sequence diagrams, env vars, addresses, reproduction steps; docs/ARCHITECTURE.md; in-app docs and spec.
- Track: Decentralized Payments / Digital Ownership (business payment tool).

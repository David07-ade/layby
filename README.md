# Layby

Pay-in-N instalment plans for digital items on QDay's Aevum testnet, paid in tUSD8.

A merchant lists a ticket, licence, course seat or game item as an ERC-721 token, with a price and a schedule such as "25% now, then 3 payments a week apart". The buyer pays the down payment and pre-authorises each later payment for its exact amount and due window. A collector agent takes each payment when it falls due. The contract holds the item until the last payment, then releases it to the buyer automatically. If a payment is missed and its grace period runs out, the item goes back to the merchant and the buyer gets back what they paid, minus a restocking fee capped at 20%.

Built for the Aevum Builder Challenge #1. MIT licence. Testnet only.

- **Live app:** https://site-one-vert-27.vercel.app (add `?demo=1` to explore without a wallet)
- Deeper design notes, API examples and the collector's decision rules: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Third-party code and licences: [NOTICE](NOTICE)

## Contents

- [The problem](#the-problem)
- [The user journey in 5 steps](#the-user-journey-in-5-steps)
- [Testnet addresses](#testnet-addresses)
- [Architecture](#architecture)
- [Flows](#flows)
- [How Layby uses Aevum](#how-layby-uses-aevum)
- [Safety model](#safety-model)
- [Environment variables](#environment-variables)
- [Reproduce it step by step](#reproduce-it-step-by-step)
- [Live runs](#live-runs)
- [Known constraints](#known-constraints)
- [Business model](#business-model)
- [Roadmap](#roadmap)
- [Repository layout](#repository-layout)

## The problem

Stablecoin checkout is pay-in-full or nothing. Card shoppers expect "pay in 4", and buy-now-pay-later is a large, proven market, but nothing like it exists for stablecoins.

Card BNPL hands the item over on day one, so the provider carries credit risk and has to underwrite. Layby uses the older layaway model instead: the item stays in escrow until it is paid off. Nobody carries credit risk, so no underwriting, KYC or credit check is needed, and the whole thing can run permissionlessly onchain.

The hard part onchain is collection. A schedule needs someone to pull each payment on time, and the usual answer is an open token allowance to a bot. Layby avoids that. The buyer never grants an open allowance to a key. The collector's key can only pay a buyer's own plan into Layby's escrow, one `payNext` per use, per plan, with capped gas; it can never send money anywhere else (see [Safety model](#safety-model)).

## The user journey in 5 steps

1. **List.** The merchant mints or picks an item and lists it with a price, down payment, number of payments (1 to 12), interval, grace period and restocking fee. The item moves into the Layby contract at listing, so a listed item is always deliverable.
2. **Check out.** The buyer picks how to pay:
   - **Wallet:** sign one EIP-3009 authorisation per payment (down payment plus each instalment), each for its exact amount and due window, then send one checkout transaction.
   - **Smart account:** one transaction that approves Layby, starts the plan and gives the collector's key a session for this plan only (sessions are per key and plan, so each plan has its own) that can only call `payNext` on this plan.
3. **Pay over time.** When each payment's window opens, the collector agent submits it. The buyer can also pay early from the plan page, and anyone can pay on the buyer's behalf.
4. **Paid off.** The last payment releases the item to the buyer in the same transaction. The merchant gets the price minus a 1% protocol fee.
5. **Missed payment or cancel.** If a payment is still unpaid when its grace period ends, anyone can foreclose: the item goes back to the merchant, the merchant keeps the restocking fee, and the buyer is refunded the rest of what they paid. The buyer can also cancel at any time, which settles the same way.

## Testnet addresses

### Aevum testnet (verified onchain, 2026-12-07)

| What | Value |
|---|---|
| Chain id | `44005` |
| RPC | `https://rpc-test.qday.info` |
| Explorer (Blockscout) | https://explorer-test.qday.info (API: `https://explorer-test.qday.info/api`) |
| Faucet | https://faucet.qday.info |
| Gas token | tQDAY (18 decimals) |
| tUSD8 | [`0x456569838f1d43009A91ebA4263147Afd7233483`](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483), 6 decimals. A FiatToken-v2-style proxy with EIP-3009 `receiveWithAuthorization`, `transferWithAuthorization`, `cancelAuthorization` and EIP-2612 `permit`. EIP-712 domain name `tUSD8`, version `"2"`. |
| ERC-4337 EntryPoint v0.7 | [`0x0000000071727De22E5E9d8BAf0edAc6f37da032`](https://explorer-test.qday.info/address/0x0000000071727De22E5E9d8BAf0edAc6f37da032) (canonical address) |
| Bundler, paymaster, SDK | Not published by QDay yet (their docs say Q1 2027). Layby's collector bundles its own UserOperations through `handleOps`. |

### Layby deployment

These come from `deployments/aevum.json`, written by `scripts/deploy.js`.

<!-- LIVE:ADDRESSES -->
| Contract | Address | Verified source |
|---|---|---|
| Layby | [`0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5`](https://explorer-test.qday.info/address/0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5) | [verified](https://explorer-test.qday.info/address/0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5#code) |
| DemoPass (demo ERC-721) | [`0x9Dc410FA7698cE593837B484f60E295612E269D3`](https://explorer-test.qday.info/address/0x9Dc410FA7698cE593837B484f60E295612E269D3) | [verified](https://explorer-test.qday.info/address/0x9Dc410FA7698cE593837B484f60E295612E269D3#code) |
| LaybyAccountFactory | [`0x1239cc4382e2Ece1b0e72e91C31917168374Ef5e`](https://explorer-test.qday.info/address/0x1239cc4382e2Ece1b0e72e91C31917168374Ef5e) | [verified](https://explorer-test.qday.info/address/0x1239cc4382e2Ece1b0e72e91C31917168374Ef5e#code) |
| Collector key (gas only) | [`0xc8Fc6f37c6840e56B31c92Caf8893AC15471E9BB`](https://explorer-test.qday.info/address/0xc8Fc6f37c6840e56B31c92Caf8893AC15471E9BB) | n/a |
| Fee recipient | [`0x83715b9ab6e0cfda0159c97530e9e4cfc8e7c1cf`](https://explorer-test.qday.info/address/0x83715b9ab6e0cfda0159c97530e9e4cfc8e7c1cf) | n/a |
| Deploy block | 5135744 | n/a |
<!-- /LIVE:ADDRESSES -->

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Web app (web/, React and wagmi v2 with viem)"]
    Shop["Shop and checkout"]
    Plans["My plans and plan page"]
    Sell["Merchant: mint and list"]
    Acct["Smart account: create, fund, revoke key"]
  end

  Wallet["Buyer wallet (EOA)"]
  Owner["Smart-account owner (EOA)"]

  subgraph Aevum["Aevum testnet, chain 44005"]
    Layby["Layby.sol: listings, plans, escrow"]
    Token["tUSD8: EIP-3009 + permit"]
    NFT["DemoPass and other allowlisted ERC-721s"]
    EP["EntryPoint v0.7"]
    Account["LaybyAccount: owner + session keys"]
    Factory["LaybyAccountFactory (CREATE2)"]
  end

  subgraph Agent["Collector agent (collector/, Node)"]
    Scan["scan: PlanStarted logs in 1000-block chunks"]
    Decide["decide: collect, userop, foreclose or wait"]
    Act["act: collect, foreclose, handleOps"]
  end

  Shop --> Wallet
  Shop --> Owner
  Wallet -- "EIP-712 ReceiveWithAuthorization signatures" --> Shop
  Wallet -- "checkoutWithAuths, payNext, cancel, cancelAuthorization" --> Layby
  Owner -- "executeBatch: approve + checkout + addSession" --> Account
  Factory -- "createAccount" --> Account
  Sell -- "mint, approve, list" --> Layby
  Plans -- "reads events, nextDue, sigOf" --> Layby

  Scan --> Decide --> Act
  Act -- "collect(id) and foreclose(id)" --> Layby
  Act -- "handleOps with a session-key UserOp" --> EP
  EP -- "validateUserOp, execute" --> Account
  Account -- "payNext(id)" --> Layby
  Layby -- "receiveWithAuthorization and transferFrom" --> Token
  Layby -- "escrow and release" --> NFT
  Scan -.->|eth_getLogs| Layby
```

- **Layby.sol** holds every listed item and every payment in escrow until the plan settles. Settlement is one step: payoff, foreclose or cancel.
- **LaybyAccount.sol** is a minimal ERC-4337 v0.7 account. The owner can do anything. Sessions are stored per (key, plan id), so one collector key can serve several plans on one account. A session can only call one selector on one target for its plan id, a limited number of times, inside a time window, with capped gas and no paymaster.
- **The collector** has no database. It rebuilds the plan list from `PlanStarted` logs, caches its scan cursor in `collector/.state.json`, and logs one JSON line per action. Its key only pays gas.
- **The site** is plain HTML and JavaScript with a vendored ethers v6 build and no build step. It reads everything from the chain and links every transaction to the explorer. `?demo=1` runs it against a local fixture with no wallet.

## Flows

### Wallet plan (EIP-3009 authorisations)

```mermaid
sequenceDiagram
  autonumber
  actor Buyer as Buyer wallet
  participant Site
  participant Layby
  participant Token as tUSD8
  participant Collector

  Buyer->>Site: Choose "Pay with wallet"
  Site->>Layby: listing(id), amountOf(id,k), windowOf(id,k,start), nonceOf(id,k)
  loop k = 0 to N, one wallet prompt each
    Site->>Buyer: Sign ReceiveWithAuthorization for payment k
    Buyer-->>Site: signature k
  end
  Buyer->>Layby: checkoutWithAuths(id, start, sigs)
  Layby->>Layby: recover every signature, store sigs 1..N
  Layby->>Token: receiveWithAuthorization(buyer to Layby, down payment, sig 0)
  Layby-->>Buyer: PlanStarted, Paid(k=0)
  loop each instalment k = 1 to N
    Collector->>Layby: nextDue(id)
    Note over Collector: waits until validAfter(k) has passed
    Collector->>Layby: collect(id)
    Layby->>Token: receiveWithAuthorization(buyer to Layby, a_k, window k, nonce k, stored sig k)
    Layby-->>Collector: Paid(id, k, a_k)
  end
  Note over Layby: last payment triggers payoff in the same transaction
  Layby->>Token: transfer price minus 1% to merchant, 1% to fee recipient
  Layby->>Buyer: NFT transferFrom Layby to buyer, PaidOff(id)
```

### Smart-account plan (session key and self-bundled UserOps)

```mermaid
sequenceDiagram
  autonumber
  actor Owner as Account owner
  participant Account as LaybyAccount
  participant Layby
  participant Token as tUSD8
  participant Collector
  participant EP as EntryPoint v0.7

  Owner->>Account: executeBatch([approve, checkout, addSession])
  Account->>Token: approve(Layby, price)
  Account->>Layby: checkout(id, start) in pull mode
  Layby->>Token: transferFrom(account to Layby, down payment)
  Account->>Account: addSession(collector, target Layby, selector payNext, planId id, uses N, window)
  loop each instalment k = 1 to N
    Note over Collector: window k open and session live
    Collector->>Layby: eth_call payNext(id) from the account (dry run)
    Collector->>EP: getUserOpHash(op), then sign with the session key
    Collector->>EP: handleOps([op], beneficiary collector)
    EP->>Account: validateUserOp(op)
    Account->>Account: check key, target, selector, plan id, gas caps, no paymaster, uses left
    Account-->>EP: validationData with validAfter and validUntil
    EP->>Account: execute(Layby, 0, payNext(id))
    Account->>Layby: payNext(id)
    Layby->>Token: transferFrom(account to Layby, a_k)
    EP->>Collector: gas refund from the account's prefund
  end
  Layby->>Account: NFT on the last payment, PaidOff(id)
```

### Missed payment and foreclose

```mermaid
sequenceDiagram
  autonumber
  actor Buyer
  participant Layby
  participant Token as tUSD8
  participant Collector
  actor Merchant

  Note over Buyer: balance too low, or the buyer used "Stop future payments" (cancelAuthorization)
  Collector->>Layby: collect(id) inside window k
  Layby->>Token: receiveWithAuthorization(...)
  Token-->>Layby: revert
  Layby-->>Collector: whole call reverts, plan state unchanged
  Note over Collector: logs the skip and retries each tick until validBefore(k)
  Note over Buyer: can still payNext(id) at any time before validBefore(k)
  Collector->>Layby: foreclose(id) once now is at or after validBefore(k)
  Layby->>Layby: restock = min(price x restockBps / 10000, paid), refund = paid - restock
  Layby->>Token: transfer restock to merchant
  Layby->>Token: transfer refund to buyer
  Layby->>Merchant: NFT back to the merchant
  Layby-->>Collector: Foreclosed(id, refund, restock)
```

Example from the local end-to-end run: price 20 tUSD8, 25% down, 3 instalments, 10% restock. The buyer paid 10 tUSD8 (down payment plus instalment 1), instalment 2 failed, foreclose refunded 8 tUSD8 to the buyer, paid a 2 tUSD8 restock fee to the merchant, and returned the pass to the merchant. No protocol fee is taken on a default.

## How Layby uses Aevum

### tUSD8 and EIP-3009 (wallet plans)

tUSD8 implements Circle's FiatToken v2 authorisation functions. Layby uses `receiveWithAuthorization`, not `transferWithAuthorization`, because the token only accepts it from the payee (`msg.sender == to`). Only the Layby contract can redeem an authorisation made out to Layby, so a collector or a front-runner can't redirect the money or submit it anywhere else.

Each payment `k` has a fixed amount, window and nonce, all computed by the contract:

| Field | Down payment (k = 0) | Instalment k = 1..N |
|---|---|---|
| `from` | buyer | buyer |
| `to` | Layby | Layby |
| `value` | `price x downBps / 10000` | `(price - down) / N`, the last one also takes the rounding dust |
| `validAfter` | `0` | `start + k x interval` |
| `validBefore` | `start + 3600` | `validAfter + grace` |
| `nonce` | `keccak256(abi.encode(chainid, layby, id, k))` | same |

The app builds the typed data with `web/src/lib/sign.ts` (a TypeScript port of the earlier `site/lib/sign.js`; `web/test/sign.test.ts` proves the two produce byte-identical typed data). It reads the domain from the token and refuses to prompt if it doesn't match the token's `DOMAIN_SEPARATOR()`:

```js
// web/src/lib/sign.ts (ethers-style sketch of the same typed data; the site/lib/sign.js original works in Node and the browser)
const domain = { name: await token.name(), version: "2", chainId, verifyingContract: tokenAddress };
const types = { ReceiveWithAuthorization: [
  { name: "from", type: "address" }, { name: "to", type: "address" },
  { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" },
  { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" } ] };

const sigs = await LaybySign.signAuths(ethers, { token, buyer, layby, id, start });
await layby.connect(buyer).checkoutWithAuths(id, start, sigs); // [{v, r, s}] for k = 0..N
```

At checkout Layby recovers every signature against the token's domain separator before it stores anything, so a bad signature fails the checkout instead of failing a payment weeks later. Collection then needs no signature argument at all:

```js
await layby.connect(collector).collect(id); // redeems stored sig k only inside window k
```

The buyer can revoke any future payment directly on the token. The site's "Stop future payments" button does this for every remaining nonce:

```js
const nonce = await layby.nonceOf(id, k);
const sig = await buyer.signTypedData(domain,
  { CancelAuthorization: [{ name: "authorizer", type: "address" }, { name: "nonce", type: "bytes32" }] },
  { authorizer: buyer.address, nonce });
const { v, r, s } = ethers.Signature.from(sig);
await token.connect(buyer).cancelAuthorization(buyer.address, nonce, v, r, s);
```

`permit` is present on tUSD8 with the same domain, and the fork tests check the domain. Layby doesn't use it yet: catch-up payments use an exact-amount `approve` followed by `payNext`. A permit-based `payNext` is a small roadmap item.

### ERC-4337 EntryPoint v0.7 and session keys (smart-account plans)

`LaybyAccount` is a minimal v0.7 account written for Layby (no third-party AA code). The owner signs with a 65-byte ECDSA signature. A session key signs with 85 bytes: its 20-byte address followed by a 65-byte signature over `toEthSignedMessageHash(userOpHash)`.

A session is registered by the owner (or by the account itself inside a batch):

```js
const session = {
  target: layby.target,                                   // only this contract
  selector: layby.interface.getFunction("payNext").selector, // only this function
  planId: id,                                             // only this plan
  validAfter: start + interval,                           // not before instalment 1 opens
  validUntil: lastValidBefore,                            // gone after the last grace period
  usesLeft: count,                                        // one use per instalment
};
await account.connect(owner).executeBatch(
  [tUSD8, layby.target, account.target],
  [ token.interface.encodeFunctionData("approve", [layby.target, currentAllowance + price]), // never shrink: other plans pull from it too
    layby.interface.encodeFunctionData("checkout", [id, start]),
    account.interface.encodeFunctionData("addSession", [collectorAddress, session]) ]); // stored at sessions(collector, id)
```

During `validateUserOp` the session path reads the plan id from the call data, loads `sessions(key, planId)`, and returns `SIG_VALIDATION_FAILED` unless all of these hold:

- the call is exactly `execute(session.target, 0, data)`, and `data` starts with `session.selector` followed by `session.planId`. The check follows the same ABI offset the decoder in `execute` will use, so the bytes checked are the bytes that run;
- `usesLeft > 0` (decremented only when validation passes);
- `paymasterAndData` is empty;
- `verificationGasLimit <= 500,000`, `callGasLimit <= 500,000`, `preVerificationGas <= 100,000`;
- `maxFeePerGas <= sessionMaxFeePerGas` (10 gwei by default, owner-adjustable; Aevum runs at about 1 gwei).

The time window goes back to the EntryPoint in `validationData` (`validUntil << 160 | validAfter << 208`), so the EntryPoint itself rejects an expired or early op.

### Self-bundling

QDay hasn't published a bundler, so the collector is its own bundler. It builds the op, dry-runs it, signs it with its session key and sends `handleOps` from its EOA, naming itself as beneficiary so the account's prefund reimburses its gas:

```js
// collector/src/userop.js and act.js, simplified
const op = {
  sender: account, nonce: await entryPoint.getNonce(account, 0n), initCode: "0x",
  callData: accountIface.encodeFunctionData("execute", [layby, 0n, laybyIface.encodeFunctionData("payNext", [id])]),
  accountGasLimits: packUint128(300_000n, 245_000n),       // verification | call (measured 160,764 x 1.5)
  preVerificationGas: 60_000n,
  gasFees: packUint128(fee, fee),                          // fee = min(2 x gasPrice, sessionMaxFeePerGas)
  paymasterAndData: "0x", signature: "0x",
};
await provider.call({ from: account, to: layby, data: payNextCalldata }); // a revert here costs nothing
const hash = await entryPoint.getUserOpHash(op);
op.signature = ethers.concat([collector.address, collector.signingKey.sign(ethers.hashMessage(ethers.getBytes(hash))).serialized]);
await entryPoint.handleOps.staticCall([op], collector.address);           // validation failures show up here
const gasLimit = (await entryPoint.handleOps.estimateGas([op], collector.address)) * 13n / 10n; // 1,000,000 if the estimate fails
await entryPoint.handleOps([op], collector.address, { gasLimit });
```

The dry run matters because in v0.7 a validated op whose call reverts still uses up its nonce and one session use. Simulating first means a failing `payNext` (no balance, plan already settled) costs nothing.

### Aevum block timing

Aevum makes a block about every second (about 85,000 a day), so the latest block's timestamp is chain time to within a second or two. Local clocks are not trusted: the machine this was built on ran 68 seconds fast.

- **Everything uses chain time.** The site, the collector and the e2e script measure `skew = local clock - latest block timestamp` on start and every minute, and use `chainNow = local clock - skew` wherever a time is chosen or compared: the checkout `start`, the schedule and "due" display, the signing budget, and every collector decision. The collector logs the skew at startup and warns when it is over 30 seconds.
- **Plans start on chain time.** Checkout passes `start = chainNow`, and the contract accepts any `start` within 300 seconds of the block time, as long as instalment 1 isn't already due.
- **The collector acts strictly on chain time.** `collect` and session UserOps are sent only while `validAfter < chainNow < validBefore - 5`, so a transaction is never mined after its window has closed; `foreclose` from `chainNow >= validBefore`. Every send is simulated first with `eth_estimateGas` (gas limit = estimate x 1.3), so a boundary misjudged by a second costs no gas.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#collector) for the full decision table.

## Safety model

No key that Layby or the collector holds can send the buyer's money anywhere but into Layby's escrow for that buyer's own plan. The collector's session key gets one `payNext` per use, per plan, at most `count` uses, inside the plan's dates, with capped gas; since `payNext` allows early payment, the most it can do is pay that one plan's remaining instalments early, never more than the plan's remaining balance. Its EOA only pays gas.

| Key or actor | The most it can do | What limits it |
|---|---|---|
| **Buyer wallet** (wallet plans) | Sign N+1 authorisations. Cancel the plan (refund minus restock). Revoke any future authorisation on the token. Pay early. | Each signature is for one exact amount, paid to Layby only, valid only inside its window, with a nonce fixed per plan and payment. No open allowance is ever granted. |
| **Smart-account owner** (smart-account plans) | Everything on the account: execute, add or revoke sessions, change the session fee cap. | It's the buyer's own key. The only allowance it grants is to the Layby contract, which can only pull from `msg.sender` and only through `checkout` and `payNext`. |
| **Collector session key** (one session per plan) | Make the buyer's account call `payNext(planId)` on Layby, one call per use, at most `count` times, between `validAfter` and `validUntil`. Worst case: pays the remaining instalments earlier than scheduled, which the buyer already agreed to pay, and spends gas within the caps. | Exact target, selector and plan id. Use count. Time window enforced by the EntryPoint. Gas limits and fee cap. Paymasters forbidden. `payNext` itself pulls only the due instalment and only before its `validBefore`. The owner can `revokeSession(key, planId)` at any time, plan by plan. |
| **Collector EOA** (same `COLLECTOR_KEY`) | Call `collect(id)`, which redeems only the stored authorisation for the next payment inside its window. Call `foreclose(id)` after a grace period has ended unpaid. Pay gas for `handleOps`. | Holds no funds and no allowance. Both functions are open to anyone, so the collector has no special power: if it goes down, the buyer can `payNext` and anyone can `collect` or `foreclose`. |
| **Merchant** | List and delist its own unsold items. Set the restocking fee per listing. | `restockBps` is capped at 2000 (20%) and fixed once a plan starts. The merchant can't touch escrow, change a live plan or delist an item with an active plan. It's paid only at settlement. |
| **Layby owner** (deployer) | Allow or disallow NFT contracts for new listings. Transfer ownership. | It can't move escrowed funds or items, change the fee (`feeBps` is immutable and capped at 300) or pause anything. Disallowing a contract doesn't affect existing listings. `renounceOwnership` is disabled, because without an owner the allowlist could never change again. |
| **Anyone** | `collect` a due payment, `payNext` on a buyer's behalf, `foreclose` a plan after grace has ended. | `collect` can only move the buyer's money into Layby on schedule. Money a third party pays through `payNext` counts towards the buyer's plan, and on foreclose or cancel it is refunded to the buyer (minus the restock fee), not to the third party. |

Further controls:

- **Exact-amount signatures** with fixed nonces `keccak256(chainid, layby, id, k)`, so an authorisation can't be replayed on another plan, contract or chain.
- **Due windows.** `collect` works only while `validAfter < block.timestamp < validBefore` (it reverts at or before `validAfter`, and at or after `validBefore`). `payNext` works any time before `validBefore`. `foreclose` only works at or after `validBefore`. At every instant exactly one of "pay" (`payNext`, plus `collect` inside the window) or "foreclose" is possible, never both.
- **Plans can't start overdue.** Checkout reverts if `start` is more than 300 seconds from now or if instalment 1 would already be due.
- **Every signature is checked at checkout**, before anything is stored.
- **`nonReentrant`** on every state-changing Layby entry point. Settlement writes the final status before any external call, and outgoing NFTs use `transferFrom`, so a recipient without a receiver hook can't block settlement.
- **Allowlisted NFTs.** Only contracts the owner trusts can be listed. Items only enter escrow through `list`; any stray `safeTransferFrom` to Layby is refused.
- **Solvency.** Each plan's escrow share is exactly what it paid in. Payoff pays out `price`, and foreclose or cancel pays out `paid`. The tests assert that the contract's balance returns to zero.
- **Cancel and revoke.** The buyer can cancel a plan, call `cancelAuthorization` for any future nonce, or revoke the collector's session for any one plan. Each takes effect immediately.
- **Audit trail.** Every step emits an event: `Listed`, `Delisted`, `PlanStarted`, `Paid(id, k, amount, by)`, `PaidOff`, `Foreclosed(id, refund, restock)`, `Cancelled`, `NftAllowed`, `SessionAdded`, `SessionRevoked`. The plan page shows the full history with explorer links, and the collector writes one JSON line per action.

## Environment variables

Copy `.env.example` to `.env`, or let `node scripts/keys.js` create it. `.env` is git-ignored. All keys are fresh, testnet-only keys.

| Variable | Used by | Required | Default | Meaning |
|---|---|---|---|---|
| `DEPLOYER_KEY` | `hardhat.config.js` (`--network aevum`), deploy, verify, e2e | For any Aevum transaction | none | Deployer, Layby owner, demo merchant, and fee recipient unless `FEE_RECIPIENT` is set. Created by `scripts/keys.js`. |
| `COLLECTOR_KEY` | collector, e2e | For the collector | none | The collector's EOA and session key. Needs tQDAY for gas only. Created by `scripts/keys.js`. |
| `FEE_RECIPIENT` | `scripts/deploy.js` | No | deployer address | Address that receives the 1% protocol fee. Fixed at deploy. |
| `TICK_MS` | collector | No | `10000` (`.env.example` sets `15000`) | Milliseconds between collector ticks. |
| `NETWORK` | collector | No | `aevum` | Selects `deployments/<NETWORK>.json`. |
| `RPC` | collector | No | `https://rpc-test.qday.info` | JSON-RPC endpoint. |
| `VERIFICATION_GAS` | collector | No | `300000` | Verification gas limit for session-key UserOps. Must be at most 500000 (the account's cap). |
| `BUYER_KEY` | `scripts/e2e-testnet.js` | No | created on first run | Throwaway buyer for the end-to-end script. |
| `MODE` | `scripts/e2e-testnet.js` | No | `auth` | Same as `--mode`: `auth`, `foreclose` or `account`. |
| `FORK`, `FORK_URL` | `hardhat.config.js`, `scripts/test-fork.js` | No | unset, `http://127.0.0.1:8547` | `FORK=1` runs Hardhat as a fork of Aevum through the local proxy. |
| `FORK_UPSTREAM`, `FORK_PROXY_PORT` | `scripts/fork-proxy.js` | No | `https://rpc-test.qday.info`, `8547` | Where the fork proxy forwards to, and the local port it listens on. |

Scripts never print private keys, only addresses.

## Reproduce it step by step

Requirements: Node 22 or later, npm, git. A browser wallet (MetaMask, OKX Wallet or similar) for the web app. Nothing else is installed globally.

### 1. Install and run the tests (no keys, no network)

```bash
git clone https://github.com/David07-ade/layby layby && cd layby
npm ci
npm test                 # contracts: Layby, LaybyAccount, MockUSD8, DemoPass (Hardhat, local)
npm run test:collector   # collector decision, retry, scan and UserOp logic (node --test)
npm run test:site        # earlier static site's helpers (node --test)
npx hardhat test collector/test/collector.hh.js   # collector against real contracts on local Hardhat

cd web && npm ci
npx tsc --noEmit         # type check
npx vitest run           # web helpers, including sign.test.ts (its TypeScript port of the signing code produces byte-identical typed data to `site/lib/sign.js`)
```

Two more web checks need a built or running app. `web/e2e/visual.mjs` is a layout pass over every route (run `npx vite preview --port 4196`, then `BASE=http://localhost:4196 node e2e/visual.mjs <outDir>` from `web/`). `web/e2e/live` is a Playwright suite that drives every write path on Aevum with a scripted wallet (see [Live runs](#live-runs)). CI (`.github/workflows/ci.yml`) runs the contract, collector and site tests plus, for `web/`, `tsc --noEmit`, `vitest run` and `npm run build`.

`npm test` reports some tests as pending. Those are the fork suites, which only run under `FORK=1` (next step).

### 2. Run the fork tests against real Aevum state (network, no keys)

```bash
npm run test:fork
npm run test:fork -- collector/test/collector.hh.js   # adds the collector's session-key UserOp path
```

This starts a small JSON-RPC proxy on `127.0.0.1:8547` (`scripts/fork-proxy.js`), runs Hardhat with `FORK=1` against it, and stops the proxy afterwards. The fork tests use the real EntryPoint v0.7 and the real tUSD8: they check the token's EIP-712 domain, redeem a zero-value authorisation, cancel an authorisation, and run session-key UserOps through `handleOps`. If port 8547 is busy, set `FORK_PROXY_PORT=8561` (or any free port). Why the proxy is needed is under [Known constraints](#known-constraints).

### 3. Make keys and fund them

```bash
node scripts/keys.js     # writes DEPLOYER_KEY and COLLECTOR_KEY to .env, prints the two addresses
```

Go to https://faucet.qday.info and fund:

- the **deployer** with about 1 tQDAY and at least 40 tUSD8. The end-to-end script tops up its buyer to 20 tUSD8 and 0.2 tQDAY, and a smart account to 20 tUSD8 and 0.5 tQDAY, per run;
- the **collector** with a little tQDAY for gas.

### 4. Deploy and verify

```bash
npx hardhat run scripts/deploy.js --network aevum   # Layby + DemoPass + LaybyAccountFactory, allowlists DemoPass
npx hardhat run scripts/verify.js --network aevum   # verifies on Blockscout
```

`deploy.js` writes `deployments/aevum.json` (`chainId`, `layby`, `demoPass`, `token`, `feeRecipient`, `feeBps`, `entryPoint`, `deployBlock`). It refuses any chain other than 44005 or local Hardhat. On `--network hardhat` it deploys a mock tUSD8 instead.

`deploy.js` also deploys `LaybyAccountFactory` (for the smart-account path) and writes it as `accountFactory`, with its constructor args, so `verify.js` verifies it too. On Aevum it also fills `site/config.js` (the earlier static site). The web app has its values in `web/src/lib/config.ts` (see step 7).

### 5. Run the end-to-end script (optional, prints explorer links)

```bash
node scripts/e2e-testnet.js --mode auth --network aevum        # wallet plan collected to payoff
node scripts/e2e-testnet.js --mode foreclose --network aevum   # instalment 2 fails, plan foreclosed
node scripts/e2e-testnet.js --mode account --network aevum     # smart account + session-key UserOps (needs accountFactory)
```

Each run uses a 20 tUSD8 plan with 3 instalments 120 seconds apart and 120 seconds of grace, and writes `deployments/e2e-<mode>.md` with explorer links for every transaction. A run takes roughly 10 minutes. The same script runs locally with time travel and no keys: `MODE=auth npx hardhat run scripts/e2e-testnet.js --network hardhat`.

### 6. Start the collector

In production it runs on GitHub Actions (`.github/workflows/collector.yml`): every 6 hours a run starts and keeps the collector going for 5 h 50 min, one run at a time, with its state cached between runs. It needs the repository secret `COLLECTOR_KEY`. To run it locally instead:

```bash
npm run collector
```

It reads `deployments/aevum.json` and `COLLECTOR_KEY`, scans from `deployBlock`, and prints one JSON line per action, for example:

```json
{"t":"2026-12-07T10:02:11.000Z","id":"3","k":1,"action":"collect","tx":"0x..."}
```

Stop it with Ctrl+C. It is safe to restart or to run twice: payments are tied to nonces and the contract refuses double payment.

### 7. Run the web app

The web app (`web/`) keeps its deployment values in `web/src/lib/config.ts` (`layby`, `demoPass`, `accountFactory`, `collector`, `deployBlock` and the rest), copied from `deployments/aevum.json`. If you deploy your own contracts, update that file, then:

```bash
cd web && npm ci && npm run dev      # dev server
npm run build                        # type check and production build into web/dist
```

Open the URL Vite prints. The wallet is asked to add or switch to Aevum (chain 44005) on connect. To look around without a wallet or deployed contracts, add `?demo=1`, which uses a local fixture. Pages: Home (the dashboard once a wallet is connected), Shop, Sell, Account, Plan, How it works (`/how`), FAQ (`/faq`), Docs (`/docs`) and Spec (`/spec`).

Deploy to Vercel with the project root set to `web/`; `web/vercel.json` sets the build, output folder and the single-page rewrite. The live app is at https://site-one-vert-27.vercel.app.

The earlier static version in `site/` is kept for reference and shares the same contracts. It needs no build: fill in `site/config.js` and serve the folder with any static host, for example `npx --yes http-server site -p 8080`.

A typical walk-through: **Sell** (mint a demo pass and list it with the "Demo: 4 payments, 2 min apart" preset), **Shop** (open it and check out with the wallet or a smart account), then **Account** and **Dashboard** (watch the collector's payments land, or press "Stop future payments" to see a foreclose).

## Live runs

Transaction links from `scripts/e2e-testnet.js` on Aevum testnet. The full logs are in `deployments/e2e-*.md`. The web app was also driven end to end on Aevum by a Playwright suite (`web/e2e/live`, 5 scenarios covering every write path, 47 transactions): [deployments/e2e-web.md](deployments/e2e-web.md).

<!-- LIVE:RUNS -->
All three runs were on Aevum testnet on 2026-12-07 with 0.20 tUSD8 plans (25% down, 3 instalments every 120 s, 120 s grace). Full step-by-step logs with every transaction: [e2e-auth.md](deployments/e2e-auth.md), [e2e-foreclose.md](deployments/e2e-foreclose.md), [e2e-account.md](deployments/e2e-account.md).

| Run | Result | Key transactions |
|---|---|---|
| Wallet plan (`MODE=auth`) | Paid off; pass #1 delivered to the buyer | [checkout with 4 signed authorisations](https://explorer-test.qday.info/tx/0x16427a94b5d0a0d6297af6a3dca553be9a7f2986c2667936e702e25757167a35), [collect 1](https://explorer-test.qday.info/tx/0xce1f4c7f33207599d2dc5ae61e396b00702ad57094c58d17fecd564787437eea), [collect 2](https://explorer-test.qday.info/tx/0x222b57d249b4994a51b93f64003ee338d7d65a2fbe79654ce84ee8fcb4f0196c), [collect 3 + payoff](https://explorer-test.qday.info/tx/0x544efe76a5ad11cdd5cd4ecf2cb690904fd418ec5c9cb8dc3ea96c2094f56b34) |
| Missed payment (`MODE=foreclose`) | Foreclosed; buyer refunded 0.08, merchant kept 0.02 restock, pass #2 back with the merchant | [foreclose](https://explorer-test.qday.info/tx/0x07286d0eb71cf50f80d3307ec69a381284eeca19b0c5ed22878ebdb00209501c) |
| Smart account (`MODE=account`) | Paid off by the collector's session key through EntryPoint v0.7; pass #3 delivered to the buyer's account | [create account](https://explorer-test.qday.info/tx/0x17b60e4534f5d3a08bba7d3081b732bc0a7c7de59e1ccbf2c32e0b5ac7f2ea38), [UserOp 1](https://explorer-test.qday.info/tx/0xa8ef8484cb9f4da97b0388e16ea98bca0e9d41aaf9f167762da689b267bb476c), [UserOp 2](https://explorer-test.qday.info/tx/0xa338b13e10fc6b9daca8ad0eb0c4fe1ab6aadd2baadd4a7c407e495c259231aa), [UserOp 3 + payoff](https://explorer-test.qday.info/tx/0x20c685e2d4b328ab54443a30ee300424e28ab35c58453bb3d802c1abb7b9e0d1) |
<!-- /LIVE:RUNS -->

## Known constraints

- **Testnet only.** tUSD8 and tQDAY have no value. The contracts are unaudited.
- **No public bundler, paymaster or SDK on Aevum yet.** The collector bundles its own UserOperations with `handleOps`, and the smart account pays its own gas in tQDAY. Session-key ops are not allowed to use a paymaster at all, so a leaked key can't attach one. When QDay publishes its stack, the same ops can go to a public bundler.
- **N wallet prompts on the wallet path.** Every EIP-3009 authorisation is its own EIP-712 signature, so "pay in 4" means 5 prompts (down payment plus 4). The site shows "Signature 2 of 5: 12.50 tUSD8, due 14 Dec" on each one. Because `start` is fixed before signing, the site gives a signing budget (`max(30, min(240, interval - 45))` seconds) and restarts with a fresh schedule if it runs out. The smart-account path needs one transaction. Checkout gas, measured on an Aevum fork with the real tUSD8: `checkoutWithAuths` with 12 instalments about 1.05M (the block gas limit is 30M); the smart-account batch (approve + checkout + session) about 214k.
- **Aevum block cadence and clocks.** Blocks come about every second. Nothing trusts the local clock: the site, collector and e2e script use chain time (local clock minus its measured skew to the latest block). The sell form's demo presets use 2- and 3-minute intervals with 90 and 120 seconds of grace; the form requires an interval of at least 2 minutes and a grace of at least 60 seconds (the contract minimum interval is 60). See [Aevum block timing](#aevum-block-timing).
- **Hardhat is pinned to 2.20.1** for reproducibility. That release runs its EVM in pure JavaScript, with no native binary to download or allow. It tops out at the Shanghai hardfork, so contracts compile for `evmVersion: shanghai`, and `@openzeppelin/contracts` is pinned to 5.1.0 because later 5.x releases use `mcopy`, a Cancun opcode.
- **Forking needs a local proxy.** Aevum's block headers carry a `withdrawalsRoot` but omit the `withdrawals` list. Hardhat 2.20.1's fork code then treats them as pre-Shanghai and rejects the header. `scripts/fork-proxy.js` listens on `127.0.0.1` only and adds `withdrawals: []` to any block result that has a `withdrawalsRoot` and no list. Aevum's root is the empty-trie root, so the patched block is consistent. The proxy is test infrastructure only: deploy, collector and site talk to the RPC directly.
- **A failed session-key op still uses one session use** (ERC-4337 v0.7 keeps validation state when the call reverts). The collector dry-runs `payNext` first, so this only happens if state changes between the dry run and the block.
- **A buyer that the token blacklists would block foreclose**, because the refund transfer to them would revert. tUSD8's blacklist is admin-controlled, and on testnet this is low risk. A pull-based refund (the buyer claims it) would remove it.
- **Log scans are capped at 1000 blocks.** The Aevum RPC refuses `eth_getLogs` ranges over 1000 blocks, so the collector reads `PlanStarted` in 1000-block chunks from `deployBlock` once and then from its saved cursor. The site never scans from `deployBlock`: listings, plans and smart-account sessions come from contract views, and one plan's history is read from the block of its start time onwards (found by a ~1 block/s guess and a binary search), filtered on the plan id, and cached in localStorage.

## Business model

- **Protocol fee: 1% of the price, paid by the merchant on payoff.** It's set at deploy (`feeBps = 100`) and immutable, with a hard cap of 3% in the contract. It covers the collector's gas on wallet plans. Smart-account plans reimburse the collector's gas from the account's own prefund.
- **Restocking fee on default: set by the merchant per listing,** 10% by default, hard-capped at 20%, and never more than what the buyer has paid. It goes to the merchant, not to Layby, to cover the cost of holding an item for a buyer who walked away. No protocol fee is charged on a default or cancel.
- **Why merchants would pay it.** Instalments raise conversion on higher-priced items (event passes, course seats, software licences, in-game items) without the merchant taking credit risk. The item stays in escrow, so the worst case is getting it back plus the restocking fee.
- **Why buyers would use it.** No credit check and no interest. The buyer never grants an open allowance, can see every payment before signing, and can cancel or stop future payments at any time.

## Roadmap

- **Lender pool for "get it now".** Liquidity providers pre-fund the merchant at checkout so the buyer gets the item on day one, with the instalments repaying the pool. That brings credit risk, so it needs pricing and limits, and it is a separate product from the no-risk layaway core.
- **Our own tUSD8 paymaster,** so smart-account buyers pay UserOp gas in tUSD8 instead of holding tQDAY. Session ops would allow that one paymaster only, keeping the current paymaster ban for everything else.
- **x402 checkout,** so an HTTP 402 response from a merchant or an AI agent can start a Layby plan directly.
- **QDay SDK session keys** once QDay publishes its bundler, paymaster and SDK (their docs say Q1 2027), replacing self-bundling where it makes sense.
- **Permit-based catch-up payments,** removing the separate `approve` transaction from "pay now".
- **Mainnet,** after an audit.

## Repository layout

```
contracts/
  Layby.sol                  listings, plans, escrow, settlement
  DemoPass.sol               open-mint ERC-721 for the demo
  aa/LaybyAccount.sol        ERC-4337 v0.7 account with session keys
  aa/LaybyAccountFactory.sol CREATE2 factory
  aa/PackedUserOperation.sol, aa/IEntryPointMin.sol   written from the ERC-4337 spec
  interfaces/IERC3009.sol    the tUSD8 functions Layby calls
  test/MockUSD8.sol          local stand-in for tUSD8 (EIP-3009 + permit, domain tUSD8 / "2")
collector/src/               scan, decide, act, userop, retry, config
web/                         the live app: React, Vite, TypeScript, Tailwind (src/, test/, e2e/)
site/                        earlier static site, kept for reference
.github/workflows/           ci.yml, collector.yml
scripts/                     keys, deploy, verify, e2e-testnet, fork-proxy, test-fork
test/                        Hardhat tests (fork suites run under FORK=1)
tests/site/                  node --test tests for the earlier site's helpers
deployments/                 aevum.json and e2e-*.md after a live run
```

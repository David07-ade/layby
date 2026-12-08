# Layby architecture

This document explains how each part of Layby works and how it uses Aevum's platform pieces: tUSD8's EIP-3009 authorisations, the ERC-4337 v0.7 EntryPoint, session keys and self-bundling. It includes API examples for every main call. The [README](../README.md) has the overview, the safety table, the environment variables and the reproduction steps.

## Contents

1. [Components](#components)
2. [Plan lifecycle](#plan-lifecycle)
3. [Layby.sol](#laybysol)
4. [tUSD8 and EIP-3009](#tusd8-and-eip-3009)
5. [LaybyAccount and session keys](#laybyaccount-and-session-keys)
6. [Collector](#collector)
7. [Web app](#web-app)
8. [API examples](#api-examples)
9. [Tests](#tests)
10. [Known constraints](#known-constraints)
11. [Roadmap](#roadmap)

## Components

| Component | Path | Runs where | Holds funds? |
|---|---|---|---|
| Layby | `contracts/Layby.sol` | Aevum | Yes: every listed item and every payment, in escrow until settlement |
| LaybyAccount | `contracts/aa/LaybyAccount.sol` | Aevum, one per smart-account buyer | The buyer's own tUSD8 and tQDAY |
| LaybyAccountFactory | `contracts/aa/LaybyAccountFactory.sol` | Aevum | No |
| DemoPass | `contracts/DemoPass.sol` | Aevum | No (open-mint ERC-721 for the demo) |
| Collector | `collector/src/*.js` | Any machine with Node | No. Its key pays gas only |
| Web app | `web/` | Vercel or any static host, built with Vite | No |
| Earlier static site | `site/` | Any static host, no build step; kept for reference, same contracts | No |
| Scripts | `scripts/*.js` | Developer machine | No |

Platform contracts Layby depends on:

- **tUSD8** `0x456569838f1d43009A91ebA4263147Afd7233483`: 6 decimals, FiatToken-v2-style proxy, EIP-712 domain `{name: "tUSD8", version: "2", chainId: 44005, verifyingContract: token}`.
- **EntryPoint v0.7** `0x0000000071727De22E5E9d8BAf0edAc6f37da032`.

Nothing else is assumed. QDay's bundler, paymaster and SDK aren't published yet, so Layby uses none of them.

## Plan lifecycle

```mermaid
stateDiagram-v2
  [*] --> Listed: list()
  Listed --> Delisted: delist() by merchant
  Listed --> Active: checkoutWithAuths() or checkout()
  Active --> Active: collect() or payNext(), not the last payment
  Active --> PaidOff: last collect() or payNext()
  Active --> Foreclosed: foreclose() at or after validBefore of the next payment
  Active --> Cancelled: cancel() by buyer
  PaidOff --> [*]
  Foreclosed --> [*]
  Cancelled --> [*]
  Delisted --> [*]
```

The plan id is the listing id: one item, at most one plan. Ids start at 1, and `listingCount()` returns the last id. `status(id)` is the single source of truth for every state, including Listed.

| Outcome | NFT goes to | Merchant gets | Fee recipient gets | Buyer gets |
|---|---|---|---|---|
| PaidOff | buyer | `price - fee` | `fee = price x feeBps / 10000` | the NFT |
| Foreclosed | merchant | `restock` | 0 | `paid - restock` |
| Cancelled | merchant | `restock` | 0 | `paid - restock` |
| Delisted | merchant | 0 | 0 | n/a |

`restock = min(price x restockBps / 10000, paid)`.

## Layby.sol

### Storage

```solidity
struct Listing { address merchant; address nft; uint256 tokenId; uint128 price;
                 uint16 downBps; uint8 count; uint32 interval; uint32 grace; uint16 restockBps; }
struct Plan    { address buyer; Mode mode; Status status; uint64 start; uint8 paidCount; uint128 paid; }
mapping(uint256 => mapping(uint8 => Sig)) private _sigs; // stored authorisations 1..count (Auth mode)
```

- `Mode.Auth`: wallet plans. Instalments are collected with stored EIP-3009 signatures.
- `Mode.Pull`: smart-account plans (or any buyer who prefers allowances). Instalments are pulled with `transferFrom` from whoever calls `payNext`.

Signatures are stored in contract storage, not in event logs, so `collect(id)` takes no arguments beyond the id and anyone can call it. A stored signature is deleted when it's used, when `payNext` pays that instalment instead, and at settlement. `sigOf(id, k)` reads one.

### Limits

| Parameter | Rule | Constant |
|---|---|---|
| `count` | 1 to 12 | `MAX_COUNT = 12` |
| `interval` | at least 60 s | `MIN_INTERVAL = 60` |
| `grace` | `0 < grace <= interval` | |
| `downBps` | at most 10000 | |
| `restockBps` | at most 2000 | `MAX_RESTOCK_BPS = 2000` |
| `feeBps` | at most 300, set once in the constructor | `MAX_FEE_BPS = 300` |
| `start` | within 300 s of the block time, and `start + interval > now` | `START_SLACK = 300` |
| down payment window | `start + 3600` | `DOWN_WINDOW = 3600` |
| NFT contract | must be allowlisted by the owner | `nftAllowed` |

Because `grace <= interval`, payment windows never overlap: `validBefore(k) <= validAfter(k+1)`.

### Schedule maths

```text
down      = price x downBps / 10000                     (k = 0)
each      = (price - down) / count                      (k = 1 .. count-1)
last      = each + (price - down - each x count)        (k = count, takes the dust)

window(0) = (0, start + 3600)
window(k) = (start + k x interval, start + k x interval + grace)
nonce(k)  = keccak256(abi.encode(block.chainid, address(layby), id, k))
```

Worked example from the tests: price 1,000,001 (1.000001 tUSD8), count 3, downBps 2500 gives down 250,000, then 250,000, 250,000 and 250,001. The sum is exactly the price.

### Timing rules

| Call | Allowed when |
|---|---|
| `collect(id)` | `validAfter(k) < now < validBefore(k)`, Auth mode, k = next unpaid |
| `payNext(id)` | `now < validBefore(k)`, either mode (early payment is fine) |
| `foreclose(id)` | `now >= validBefore(k)` for the next unpaid k |
| `cancel(id)` | any time while Active, buyer only |

At every instant exactly one of "pay" (`collect` or `payNext`) or `foreclose` is possible, with no overlap and no gap.

### Checkout, in order

`checkoutWithAuths(id, start, sigs)`:

1. Status must be Listed.
2. `sigs.length == count + 1`, and `start` passes `_checkStart` (within 300 s, not already overdue). Otherwise `BadPlan`.
3. Every signature k = 0..count is recovered with `ECDSA.tryRecover` against `token.DOMAIN_SEPARATOR()` and a `ReceiveWithAuthorization` struct with `to = address(this)`. Any mismatch reverts `BadSignature` before anything is stored.
4. The plan is stored and `PlanStarted(id, buyer, Auth, start)` is emitted. Sigs 1..count are stored.
5. Sig 0 is redeemed with `receiveWithAuthorization` and `Paid(id, 0, down, buyer)` is emitted.

`checkout(id, start)` (Pull mode) does steps 1, 2 and 4, then pulls the down payment with `transferFrom(msg.sender, layby, down)`. The buyer is `msg.sender`, so a smart account can be the buyer.

### Settlement and solvency

`_settle(id, outcome, nftTo, toMerchant, toFee, toBuyer)` is shared by payoff, foreclose and cancel. It writes the final status first, clears leftover stored signatures, pays out of escrow, then moves the NFT with `transferFrom`.

Each plan's share of escrow is its `paid`, which only grows by the amount actually transferred in the same call. Payoff pays out `(price - fee) + fee = price = paid`. Foreclose and cancel pay out `restock + (paid - restock) = paid`. So escrow always covers every plan, and the tests check the contract's balance returns to zero. This assumes tUSD8 charges no fee on transfer, which it doesn't.

### Events

```solidity
event NftAllowed(address indexed nft, bool allowed);
event Listed(uint256 indexed id, address indexed merchant, address nft, uint256 tokenId, uint128 price);
event Delisted(uint256 indexed id);
event PlanStarted(uint256 indexed id, address indexed buyer, Mode mode, uint64 start);
event Paid(uint256 indexed id, uint8 k, uint128 amount, address by);
event PaidOff(uint256 indexed id);
event Foreclosed(uint256 indexed id, uint256 refund, uint256 restock);
event Cancelled(uint256 indexed id, uint256 refund, uint256 restock);
```

`Paid.by` is `msg.sender`: the buyer at checkout, the collector for `collect`, and the payer (buyer, smart account or third party) for `payNext`. Together these events are the audit trail the site's History panel shows.

### Errors

`NotDue`, `WindowClosed`, `WrongStatus`, `BadSignature`, `BadPlan`, `NotBuyer`, `NotMerchant`, `NftNotAllowed`, `CannotRenounce`. All take no arguments. The site maps each one, plus tUSD8's revert strings, to a plain sentence in `site/lib/errors.js`, for example `NotDue` becomes "This payment isn't due yet." and a low balance becomes "Not enough tUSD8 for this payment. Top up before 14 Dec 14:05."

## tUSD8 and EIP-3009

### Why `receiveWithAuthorization`

EIP-3009 offers `transferWithAuthorization` and `receiveWithAuthorization`. The second can only be submitted by the payee (`msg.sender == to`). Layby is always the payee, so:

- an authorisation can only ever move money from the buyer into the Layby contract;
- the collector, or anyone watching the mempool, can't take a signature and redeem it elsewhere;
- Layby decides when it's redeemed, and checks its own window on top of the token's.

### Typed data the buyer signs

```js
domain = { name: "tUSD8", version: "2", chainId: 44005, verifyingContract: "0x4565...3483" }
types  = { ReceiveWithAuthorization: [
  { name: "from", type: "address" }, { name: "to", type: "address" },
  { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" },
  { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" } ] }
message = { from: buyer, to: layby, value: amountOf(id, k),
            validAfter, validBefore /* windowOf(id, k, start) */, nonce: nonceOf(id, k) }
```

`web/src/lib/sign.ts` (a TypeScript port of the earlier `site/lib/sign.js`; `web/test/sign.test.ts` checks it produces byte-identical typed data) reads `name()` from the token rather than hardcoding it, builds the domain with version `"2"`, and compares its hash with the token's `DOMAIN_SEPARATOR()` before any wallet prompt. A mismatch stops with "This token's signing details don't match what we expected, so we stopped before asking you to sign." The fork test `DOMAIN_SEPARATOR matches {name(), version 2, chainId 44005, token}` checks this against the live token.

### Revoking

The buyer can revoke any unused authorisation on the token with `cancelAuthorization(authorizer, nonce, v, r, s)`, signing `CancelAuthorization(address authorizer, bytes32 nonce)` on the same domain. A later `collect` for that nonce reverts ("authorization is used or canceled"), and the plan forecloses after that payment's grace period. The site's "Stop future payments" does this for every remaining nonce and reads `authorizationState(buyer, nonce)` to show a "Future payments stopped" state. The contract test `token-level cancelAuthorization leads to foreclose` covers this path.

### Facts checked against the live token (fork tests)

- `DOMAIN_SEPARATOR()` equals the hash of `{name(), "2", 44005, token}`.
- A zero-value `receiveWithAuthorization` is accepted and marks the nonce used. This matters for listings with a 0% down payment, which still redeem authorisation 0.
- `cancelAuthorization` by the wallet blocks a later redemption of that nonce.

### Permit

tUSD8 also has EIP-2612 `permit` on the same domain. Layby doesn't use it yet. Catch-up payments from a wallet use an exact-amount `approve` then `payNext`. A `payNextWithPermit` would save that transaction and is on the roadmap.

## LaybyAccount and session keys

### Account

`LaybyAccount` is a minimal ERC-4337 v0.7 account written for Layby. `PackedUserOperation` and `IEntryPointMin` are written from the ERC-4337 specification, so no third-party AA code is imported.

| Function | Who can call it |
|---|---|
| `execute(target, value, data)`, `executeBatch(targets, datas)` | EntryPoint or owner |
| `addSession(key, session)` (stored at `(key, session.planId)`), `revokeSession(key, planId)`, `setSessionMaxFeePerGas(fee)` | owner, or the account itself (inside a batch) |
| `validateUserOp(op, userOpHash, missingAccountFunds)` | EntryPoint only |
| `sessions(key, planId)`, `owner`, `entryPoint`, `sessionMaxFeePerGas` | anyone (views) |

`LaybyAccountFactory.createAccount(owner, salt)` deploys with CREATE2 and returns the existing account if it's already there. `getAddress(owner, salt)` gives the address in advance. In ethers v6 call it as `factory.getFunction("getAddress")(owner, salt)`, because `Contract.getAddress` is reserved. The site uses salt 0.

### Session struct

```solidity
struct Session {
  address target;      // Layby
  bytes4  selector;    // payNext(uint256)
  uint256 planId;      // the plan this key may pay
  uint48  validAfter;  // site: start + interval
  uint48  validUntil;  // site: validBefore of the last instalment
  uint16  usesLeft;    // site: count
}
```

`addSession` rejects a zero key or target, a target equal to the account itself or the EntryPoint, `usesLeft == 0`, and `validUntil <= validAfter` (when `validUntil` is set).

### Signatures

| Length | Meaning | Check |
|---|---|---|
| 65 bytes | owner | `tryRecover(toEthSignedMessageHash(userOpHash), sig) == owner` |
| 85 bytes | session key | first 20 bytes are the key address, the remaining 65 are its signature over the same digest |
| anything else | invalid | returns `SIG_VALIDATION_FAILED` |

### Session validation

For an 85-byte signature, `validateUserOp` returns `SIG_VALIDATION_FAILED` (1) unless every check passes:

1. The recovered signer equals the key in the first 20 bytes.
2. `usesLeft > 0`.
3. Gas: `paymasterAndData` empty, `verificationGasLimit <= 500,000`, `callGasLimit <= 500,000`, `preVerificationGas <= 100,000`, `maxFeePerGas <= sessionMaxFeePerGas` (10 gwei by default).
4. Call: `callData` is `execute(target, 0, data)` with `target == session.target`, value 0, and `data` beginning with `session.selector` then `session.planId`. The parser reads the same ABI offset word that `execute`'s decoder uses and bounds-checks it, so dirty offsets, decoy blobs and trailing bytes can't make it check one thing and run another. `executeBatch` is unreachable from a session key because the outer selector must be `execute`.

On success it decrements `usesLeft` and returns `validUntil << 160 | validAfter << 208`, so the EntryPoint enforces the time window. The gas checks exist so a leaked key can't drain the account's tQDAY through inflated fees, a large `preVerificationGas`, or an attached paymaster.

Sessions are keyed by (key, plan id): `mapping(address => mapping(uint256 => Session))`. `validateUserOp` first reads the plan id from the call data (the first argument of the inner call, found with the same offset walk as the call check), then loads that plan's session. So one collector key can hold a separate session for every plan on the account, and starting a second plan never replaces the first plan's session. `SessionAdded(key, planId, validUntil, uses)` and `SessionRevoked(key, planId)` index both.

What the key can do in the worst case: one `payNext(planId)` per use, up to `count` uses, inside the window, for that one plan. `payNext` pulls only the next due instalment, into Layby's escrow for the buyer's own plan, and only before its `validBefore`. So the worst case is paying that plan's remaining instalments earlier than scheduled, never more than its remaining balance, plus gas within the caps. The owner can revoke each plan's session at any time.

### Why the account approves the full price

The batch approves Layby for the account's current allowance plus the plan's price (approve sets the allowance, so the site never shrinks what other plans still need; "Pay instalment now" skips the approve when the allowance already covers the payment, else approves current + amount). That allowance is held by the Layby contract, not by any key, and Layby only ever pulls from `msg.sender`: in `checkout` and `payNext`, each for exactly the amount due. So the allowance can only be spent when the account itself calls Layby, which only the owner or a scoped session key can make it do.

## Collector

The collector is a long-running Node process (`npm run collector`), run in production by GitHub Actions (`.github/workflows/collector.yml`: a run every 6 hours, each lasting 5 h 50 min, one at a time, state cached between runs, needs the repo secret `COLLECTOR_KEY`). It has no database and no special role in the contracts: everything it does, anyone could do. If it stops, the buyer can pay from the app and anyone can `collect` or `foreclose`.

### Loop

Every `TICK_MS` (default 10 s):

1. **Scan** (`scan.js`). Read `PlanStarted` logs from the last cursor to the latest block, in 1000-block chunks (the Aevum RPC refuses `eth_getLogs` ranges over 1000 blocks). Store `{buyer, mode, start}` per plan and the cursor in `collector/.state.json`, so a restart doesn't rescan from `deployBlock`. Settled plans are remembered and skipped.
2. **Decide** (`decide.js`) for each open plan, from `nextDue(id)` and chain time (`clock.js`).
3. **Act** (`act.js`, `userop.js`). Send one transaction and wait for it.
4. **Log** one JSON line per action: `{t, id, k, action, tx}` or `{t, id, k, action, error, skipped}`.

RPC errors are retried with exponential backoff and jitter (`retry.js`, 4 tries from 1.5 s). Contract reverts are not retried within a tick. They are logged as a skip and tried again next tick, until the window closes.

### Decision table

`now` is chain time: the collector's clock minus its skew to the latest block, measured at startup (and logged, with a warning over 30 s) and every 60 s after. Aevum blocks come about every second, so this is within a second or two of the next block's timestamp. `CLOSE_MARGIN_S = 5`.

| Condition (checked in order) | Action |
|---|---|
| `validBefore == 0` (plan settled or not active) | wait (and mark settled) |
| `now >= validBefore` | `foreclose` |
| `now >= validBefore - 5` | wait; a collect could be mined after the window closes |
| `now <= validAfter` | wait until `validAfter` |
| Auth mode | `collect` |
| Pull mode and the buyer is a LaybyAccount with a live session for this key, target, selector and plan | `userop` |
| Pull mode, no session | wait; the buyer pays themselves, or the plan forecloses |

### Simulation and gas

Every transaction is simulated with `eth_estimateGas` before it is sent, so a revert costs no gas, and its gas limit is the estimate x 1.3. If the estimate fails for a reason other than a revert (RPC trouble), the call is simulated with `eth_call` and a fixed limit is used: the worst case measured on an Aevum fork against the real tUSD8 (`test/fork.gas.test.js`) x 1.5.

| Call | Measured (worst case) | Fixed limit |
|---|---|---|
| `collect` (final instalment: payoff, three transfers and the NFT) | 202,016 | 305,000 |
| `foreclose` (12-instalment plan, none paid, refund to an empty balance) | 276,112 | 420,000 |
| session `payNext` inner call (final instalment) | 160,764 | 245,000 (UserOp `callGasLimit`, cap 500,000) |
| `handleOps` with one session UserOp | 220,415 | 1,000,000 (room for the full verification and call limits) |
| `checkoutWithAuths`, 12 instalments | 1,051,430 | (sent by the buyer's wallet) |
| smart-account checkout batch | 214,015 | (sent by the buyer) |

The nonce is explicit: on startup it is `max(pending tx count, highest persisted pending nonce + 1)`, then counted locally.

### UserOps

For a session plan the collector:

1. Dry-runs `payNext(id)` as an `eth_call` from the account. If that reverts, it stops here at no cost. (A validated op whose call reverts would still use its nonce and one session use.)
2. Builds the op: `initCode` empty (it only pays for accounts that already exist), `callData = execute(layby, 0, payNext(id))`, verification gas 300k (configurable with `VERIFICATION_GAS`, capped at 500k), call gas 245k (the measured final-instalment payoff x 1.5; an out-of-gas would use up the last session use), pre-verification 60k, `maxFeePerGas = maxPriorityFeePerGas = min(2 x gasPrice, account.sessionMaxFeePerGas())`, no paymaster.
3. Gets `userOpHash` from the EntryPoint and signs it with its key: `address ‖ sign(hashMessage(userOpHash))`.
4. Calls `handleOps.staticCall([op], collector)` so validation failures (`FailedOp`) show up without spending gas.
5. Sends `handleOps([op], collector)` with `estimateGas x 1.3` (1,000,000 if the estimate fails) and checks the `UserOperationEvent` for `success`.

The account's prefund pays the EntryPoint, and the EntryPoint pays the collector (the beneficiary) the actual gas cost.

### Idempotence

Calling the collector twice, or running two collectors, is safe. A second `collect` in the same window reverts `NotDue` because `paidCount` has moved on. Token nonces can't be reused. A second `foreclose` reverts `WrongStatus`.

## Web app

Live at https://site-one-vert-27.vercel.app. The app is in `web/`: React 18, Vite, TypeScript and Tailwind, with wagmi v2 and viem for the wallet and chain, Framer Motion and Embla for motion and carousels. Pages are in `web/src/pages`, shared logic in `web/src/lib`, queries and wallet setup in `web/src/app`. Deploy it to Vercel with `web/vercel.json`; build with `npm run build` in `web/`, run locally with `npm ci && npm run dev`.

| Route | Page | What it does |
|---|---|---|
| `/` | Landing, or Dashboard once a wallet is connected | Introduction; then the connected wallet's plans and listings |
| `/shop` | Shop | Items for sale with their split of down payment and instalments |
| `/item/:id` | Item | Checkout: schedule rail, terms, balance check, pay with wallet or smart account |
| `/plan/:id` | Plan | Timeline with receipts and actions: pay now, collect, settle, cancel, stop future payments, revoke collector key |
| `/sell` | Sell | Mint a demo pass and list it, with presets and a live schedule preview |
| `/account` | Account | Create and fund a smart account, add tQDAY for fees, see and revoke collector keys |
| `/how`, `/faq`, `/docs`, `/spec` | How it works, FAQ, Docs, Spec | Explanatory pages |

Details worth knowing:

- **Config** lives in `web/src/lib/config.ts` (`chainId`, `rpc`, `explorer`, `faucet`, `token`, `layby`, `demoPass`, `accountFactory`, `entryPoint`, `collector`, `deployBlock`), copied from `deployments/aevum.json`.
- **Chain time.** `web/src/lib/chaintime.ts` measures the skew to the latest block, and checkout `start`, schedules and "due" labels use chain time. Schedule maths is in `web/src/lib/schedule.ts`, smart-account batches in `web/src/lib/txplan.ts`, plain-language errors in `web/src/lib/errors.ts`.
- **Signing** is in `web/src/lib/sign.ts`, see [tUSD8 and EIP-3009](#tusd8-and-eip-3009).
- **Demo mode** (`?demo=1`) swaps the chain for a local fixture (`web/src/lib/api/demo.ts`) with simulated actions, so the app can be explored without a wallet. `?demo=0` turns it off.
- **The earlier static site** in `site/` (hash router, ethers v6, no build step) is kept for reference and shares the same contracts. The web app is a port of it and follows the same rules.

## API examples

All examples use ethers v6. `layby`, `token`, `account` and `entryPoint` are `ethers.Contract` instances. Amounts are in tUSD8 base units (6 decimals).

### Merchant: list an item

```js
await pass.connect(merchant).setApprovalForAll(layby.target, true);
// 20 tUSD8, 25% down, 3 instalments every 120 s, 120 s grace, 10% restock
const tx = await layby.connect(merchant).list(pass.target, tokenId, 20_000000n, 2500, 3, 120, 120, 1000);
const id = (await tx.wait()).logs.map((l) => layby.interface.parseLog(l)).find((e) => e?.name === "Listed").args.id;
```

### Anyone: read a schedule

```js
const l = await layby.listing(id);
for (let k = 0; k <= Number(l.count); k++) {
  const amount = await layby.amountOf(id, k);
  const [validAfter, validBefore] = await layby.windowOf(id, k, start);
  const nonce = await layby.nonceOf(id, k);
}
const { k, amount, validAfter, validBefore } = await layby.nextDue(id); // all zeros once settled
```

### Wallet buyer: check out

```js
const start = Math.floor(Date.now() / 1000);
const sigs = await LaybySign.signAuths(ethers, {
  token, buyer: signer, layby, id, start,
  onProgress: (i, n) => console.log(`signature ${i} of ${n}`),
});
await layby.connect(signer).checkoutWithAuths(id, start, sigs);
```

### Collector or anyone: collect, foreclose

```js
await layby.collect.staticCall(id);   // NotDue, WindowClosed or a token revert show up here
await layby.collect(id);
await layby.foreclose(id);            // only at or after validBefore of the next payment
```

### Buyer or anyone: pay the next instalment now

```js
const { amount } = await layby.nextDue(id);
if ((await token.allowance(payer.address, layby.target)) < amount) {
  await token.connect(payer).approve(layby.target, amount);  // exact amount, not unlimited
}
await layby.connect(payer).payNext(id);  // counts towards the buyer's plan whoever pays
```

### Buyer: cancel the plan

```js
await layby.connect(buyer).cancel(id); // refund paid - restock now, item back to the merchant
```

### Smart-account buyer: create, fund, check out with a session

```js
const addr = await factory.getFunction("getAddress")(owner.address, 0);
await factory.createAccount(owner.address, 0);
await owner.sendTransaction({ to: addr, value: ethers.parseEther("0.05") });   // tQDAY for UserOp gas
await token.connect(owner).transfer(addr, price);

const account = new ethers.Contract(addr, ACCOUNT_ABI, owner);
const start = (await provider.getBlock("latest")).timestamp; // chain time, not the local clock
await account.executeBatch(
  [token.target, layby.target, addr],
  [ token.interface.encodeFunctionData("approve", [layby.target, (await token.allowance(addr, layby.target)) + price]),
    layby.interface.encodeFunctionData("checkout", [id, start]),
    account.interface.encodeFunctionData("addSession", [collectorAddress, {
      target: layby.target, selector: layby.interface.getFunction("payNext").selector, planId: id,
      validAfter: start + interval, validUntil: start + count * interval + grace, usesLeft: count }]) ]);
```

### Smart-account owner: revoke the collector's key or lower its fee cap

```js
await account.revokeSession(collectorAddress, id); // this plan only; other plans keep their sessions
await account.setSessionMaxFeePerGas(ethers.parseUnits("2", "gwei"));
```

### Collector: build, sign and send a session-key UserOp

```js
const { buildPayNextOp, signSession } = require("./collector/src/userop.js");
const op = await buildPayNextOp(accountAddr, id, entryPoint, layby.target);
const hash = await entryPoint.getUserOpHash(op);
op.signature = signSession(op, hash, collectorWallet);         // 20-byte address ‖ 65-byte sig
await entryPoint.handleOps.staticCall([op], collectorWallet.address);
await entryPoint.handleOps([op], collectorWallet.address, { gasLimit: (await entryPoint.handleOps.estimateGas([op], collectorWallet.address)) * 13n / 10n });
```

### Owner: allow an NFT contract

```js
await layby.connect(owner).setNftAllowed(nftAddress, true); // affects new listings only
```

## Tests

| Command | What it covers |
|---|---|
| `npm test` | `test/layby.auth.test.js` (listing limits, authorised checkout, collect windows, double collect, payoff payouts, rounding), `test/layby.settle.test.js` (pull checkout, payNext timing, foreclose and cancel maths, low balance leaves state unchanged, token-level `cancelAuthorization` leads to foreclose, plans can't start overdue, renounce disabled, nothing works on a settled plan), `test/account.test.js` local part (session checks, gas caps, paymaster ban, fee cap, addSession rules, factory), `test/mockusd8.test.js` |
| `npm run test:fork` | `test/account.test.js` fork part (owner and session-key UserOps through the real EntryPoint v0.7, rejection after revoke, use-up and expiry, two plans with one key to PaidOff), `test/fork.tusd8.test.js` (live tUSD8 domain, zero-value authorisation, `cancelAuthorization`) and `test/fork.gas.test.js` (gas of every collector call against the real tUSD8) |
| `npm run test:collector` | `decide` table, retry and backoff, chunked scanning and state file, UserOp packing and fee caps |
| `npx hardhat test collector/test/collector.hh.js` | the collector against real contracts: collect to payoff, revert as skip then foreclose, no collect inside the closing margin, estimate-based gas. Under `npm run test:fork --` it adds session-key UserOps, including two plans on one account with one collector key |
| `npm run test:site` | the earlier static site's helpers: errors, formatting, schedule maths and plan states |
| `cd web && npx tsc --noEmit` and `npx vitest run` | type check, and `web/test` (chain time, errors, rail layout, schedule, and `sign.test.ts`, which proves the TypeScript signing code matches `site/lib/sign.js` byte for byte) |
| `node e2e/visual.mjs <outDir>` in `web/` | layout pass over every route at four widths, against `vite preview` |
| `web/e2e/live` (Playwright) | drives all write paths on Aevum in 5 scenarios, 47 transactions logged in [deployments/e2e-web.md](../deployments/e2e-web.md) |
| `MODE=auth npx hardhat run scripts/e2e-testnet.js --network hardhat` | whole flow locally with time travel (`auth`, `foreclose`) |

## Known constraints

See [Known constraints in the README](../README.md#known-constraints). In short: testnet only and unaudited; no public bundler, paymaster or SDK on Aevum yet, so the collector self-bundles and session ops forbid paymasters; N+1 wallet prompts on the wallet path; chain time everywhere (local clocks are not trusted), ~1 s blocks, and RPC log ranges capped at 1000 blocks; Hardhat pinned to 2.20.1 for reproducibility, with a local proxy to fork Aevum; a token-blacklisted buyer would block foreclose.

## Roadmap

See [Roadmap in the README](../README.md#roadmap): a lender pool for "get it now", a tUSD8 paymaster, x402 checkout, QDay SDK session keys once published, permit-based catch-up payments, and mainnet after an audit.

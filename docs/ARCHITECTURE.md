# Layby architecture

This document explains how each part of Layby works and how it uses Aevum's platform pieces: tUSD8's EIP-3009 authorisations, the ERC-4337 v0.7 EntryPoint, session keys and self-bundling. It includes API examples for every main call. The [README](../README.md) has the overview, the safety table, the environment variables and the reproduction steps.

## Contents

1. [Components](#components)
2. [Plan lifecycle](#plan-lifecycle)
3. [Layby.sol](#laybysol)
4. [tUSD8 and EIP-3009](#tusd8-and-eip-3009)
5. [LaybyAccount and session keys](#laybyaccount-and-session-keys)
6. [Collector](#collector)
7. [Site](#site)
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
| Site | `site/` | Any static host, no build step | No |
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

`site/lib/sign.js` reads `name()` from the token rather than hardcoding it, builds the domain with version `"2"`, and compares its hash with the token's `DOMAIN_SEPARATOR()` before any wallet prompt. A mismatch stops with "This token's signing details don't match what we expected, so we stopped before asking you to sign." The fork test `DOMAIN_SEPARATOR matches {name(), version 2, chainId 44005, token}` checks this against the live token.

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
| `addSession(key, session)`, `revokeSession(key)`, `setSessionMaxFeePerGas(fee)` | owner, or the account itself (inside a batch) |
| `validateUserOp(op, userOpHash, missingAccountFunds)` | EntryPoint only |
| `sessions(key)`, `owner`, `entryPoint`, `sessionMaxFeePerGas` | anyone (views) |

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

What the key can do in the worst case: call `payNext(planId)` up to `count` times inside the window. `payNext` pulls only the next due instalment and only before its `validBefore`. So the worst case is paying the remaining instalments earlier than scheduled, which the buyer already agreed to pay, plus gas within the caps. The owner can revoke the key at any time.

### Why the account approves the full price

The batch approves Layby for the plan's price. That allowance is held by the Layby contract, not by any key, and Layby only ever pulls from `msg.sender`: in `checkout` and `payNext`, each for exactly the amount due. So the allowance can only be spent when the account itself calls Layby, which only the owner or a scoped session key can make it do.

## Collector

The collector is a long-running Node process (`npm run collector`). It has no database and no special role in the contracts: everything it does, anyone could do. If it stops, the buyer can pay from the site and anyone can `collect` or `foreclose`.

### Loop

Every `TICK_MS` (default 10 s):

1. **Scan** (`scan.js`). Read `PlanStarted` logs from the last cursor to the latest block, in 90-block chunks because the Aevum RPC limits log ranges. Store `{buyer, mode, start}` per plan and the cursor in `collector/.state.json`, so a restart doesn't rescan from `deployBlock`. Settled plans are remembered and skipped.
2. **Decide** (`decide.js`) for each open plan, from `nextDue(id)` and two clocks.
3. **Act** (`act.js`, `userop.js`). Send one transaction and wait for it.
4. **Log** one JSON line per action: `{t, id, k, action, tx}` or `{t, id, k, action, error, skipped}`.

RPC errors are retried with exponential backoff and jitter (`retry.js`, 4 tries from 1.5 s). Contract reverts are not retried within a tick. They are logged as a skip and tried again next tick, until the window closes.

### Decision table

`block` is the latest block's timestamp (what a simulation sees). `wall` is the collector's clock (about when a transaction sent now will be mined). `STALE_S = 10`.

| Condition (checked in order) | Action |
|---|---|
| `validBefore == 0` (plan settled or not active) | wait (and mark settled) |
| `block >= validBefore` or `wall >= validBefore + 10` | `foreclose` |
| `wall >= validBefore` (but no block yet) | wait, a collect would be mined too late |
| not `block > validAfter` and not `wall >= validAfter + 10` | wait until `validAfter` |
| Auth mode | `collect` |
| Pull mode and the buyer is a LaybyAccount with a live session for this key, target, selector and plan | `userop` |
| Pull mode, no session | wait; the buyer pays themselves, or the plan forecloses |

### Sending on an idle chain

On a busy chain the collector simulates (`staticCall`) before sending, so a revert costs no gas. On an idle chain the latest block is older than the boundary it's acting on, so a simulation would wrongly report `NotDue`. In that case it sends with a fixed gas limit (collect 300k, foreclose 400k) and no simulation, because its own transaction mines a fresh block after the boundary.

### UserOps

For a session plan the collector:

1. Dry-runs `payNext(id)` as an `eth_call` from the account. If that reverts, it stops here at no cost. (A validated op whose call reverts would still use its nonce and one session use.)
2. Builds the op: `initCode` empty (it only pays for accounts that already exist), `callData = execute(layby, 0, payNext(id))`, verification gas 300k (configurable with `VERIFICATION_GAS`, capped at 500k), call gas 200k, pre-verification 60k, `maxFeePerGas = maxPriorityFeePerGas = min(2 x gasPrice, account.sessionMaxFeePerGas())`, no paymaster.
3. Gets `userOpHash` from the EntryPoint and signs it with its key: `address ‖ sign(hashMessage(userOpHash))`.
4. Calls `handleOps.staticCall([op], collector)` so validation failures (`FailedOp`) show up without spending gas.
5. Sends `handleOps([op], collector)` with a 1,000,000 gas limit and checks the `UserOperationEvent` for `success`.

The account's prefund pays the EntryPoint, and the EntryPoint pays the collector (the beneficiary) the actual gas cost.

### Idempotence

Calling the collector twice, or running two collectors, is safe. A second `collect` in the same window reverts `NotDue` because `paidCount` has moved on. Token nonces can't be reused. A second `foreclose` reverts `WrongStatus`.

## Site

A static site in `site/`: `index.html`, `app.js` (hash router, wallet, demo band), `pages/*.js`, `lib/*.js`, and a vendored `vendor/ethers.umd.min.js` (ethers 6.17.0). There is no build step, so any static host works.

| Route | What it does |
|---|---|
| `#/` | Shop: items for sale with their split of down payment and instalments |
| `#/buy/:id` | Checkout: schedule rail and table, terms, balance check, "Pay with wallet" or "Pay with smart account" |
| `#/plans` | Plans bought from this wallet or its smart account, split into "Paying now" and "Finished" |
| `#/plan/:id` | Timeline with receipts, then actions: pay now, collect, settle, cancel, stop future payments, revoke collector key. Full event history with explorer links |
| `#/sell` | Mint a demo pass and list it, with demo presets (120 s and 180 s intervals) and weekly or monthly ones |
| `#/account` | Create and fund a smart account, add tQDAY for fees, see and revoke collector keys |

Details worth knowing:

- **Config** lives in `site/config.js` (`chainId`, `rpc`, `explorer`, `faucet`, `token`, `layby`, `demoPass`, `accountFactory`, `entryPoint`, `collector`, `deployBlock`). On localhost an optional git-ignored `config.local.js` can override it.
- **Wallet signing budget.** `start` is fixed before signing. The buyer has `max(30, min(240, interval - 45))` seconds to sign all N+1 prompts. If that runs out the site says "That took too long, so the schedule has moved. Please sign again. Nothing was paid." and starts over with a fresh `start`, up to 3 times.
- **Smart-account gas.** The account pays its own UserOp gas, so checkout is blocked when the account has less than 0.02 tQDAY, with a form to top it up.
- **Event scans** run in 9,000-block chunks from `deployBlock`, cached per session.
- **Demo mode** (`?demo=1`) swaps the chain for a local fixture with simulated actions, so the whole site can be explored without a wallet.
- **Escaping.** Every interpolation goes through an escaping template, and NFT metadata is treated as untrusted.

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
const start = Math.floor(Date.now() / 1000);
await account.executeBatch(
  [token.target, layby.target, addr],
  [ token.interface.encodeFunctionData("approve", [layby.target, price]),
    layby.interface.encodeFunctionData("checkout", [id, start]),
    account.interface.encodeFunctionData("addSession", [collectorAddress, {
      target: layby.target, selector: layby.interface.getFunction("payNext").selector, planId: id,
      validAfter: start + interval, validUntil: start + count * interval + grace, usesLeft: count }]) ]);
```

### Smart-account owner: revoke the collector's key or lower its fee cap

```js
await account.revokeSession(collectorAddress);
await account.setSessionMaxFeePerGas(ethers.parseUnits("2", "gwei"));
```

### Collector: build, sign and send a session-key UserOp

```js
const { buildPayNextOp, signSession } = require("./collector/src/userop.js");
const op = await buildPayNextOp(accountAddr, id, entryPoint, layby.target);
const hash = await entryPoint.getUserOpHash(op);
op.signature = signSession(op, hash, collectorWallet);         // 20-byte address ‖ 65-byte sig
await entryPoint.handleOps.staticCall([op], collectorWallet.address);
await entryPoint.handleOps([op], collectorWallet.address, { gasLimit: 1_000_000n });
```

### Owner: allow an NFT contract

```js
await layby.connect(owner).setNftAllowed(nftAddress, true); // affects new listings only
```

## Tests

| Command | What it covers |
|---|---|
| `npm test` | `test/layby.auth.test.js` (listing limits, authorised checkout, collect windows, double collect, payoff payouts, rounding), `test/layby.settle.test.js` (pull checkout, payNext timing, foreclose and cancel maths, low balance leaves state unchanged, token-level `cancelAuthorization` leads to foreclose, plans can't start overdue, renounce disabled, nothing works on a settled plan), `test/account.test.js` local part (session checks, gas caps, paymaster ban, fee cap, addSession rules, factory), `test/mockusd8.test.js` |
| `npm run test:fork` | `test/account.test.js` fork part (owner and session-key UserOps through the real EntryPoint v0.7, rejection after revoke, use-up and expiry) and `test/fork.tusd8.test.js` (live tUSD8 domain, zero-value authorisation, `cancelAuthorization`) |
| `npm run test:collector` | `decide` table, retry and backoff, chunked scanning and state file, UserOp packing and fee caps |
| `npx hardhat test collector/test/collector.hh.js` | the collector against real contracts: collect to payoff, revert as skip then foreclose, idle-chain send. Under `npm run test:fork --` it adds session-key UserOps |
| `npm run test:site` | plain-language errors, formatting, schedule maths and plan states |
| `MODE=auth npx hardhat run scripts/e2e-testnet.js --network hardhat` | whole flow locally with time travel (`auth`, `foreclose`) |

## Known constraints

See [Known constraints in the README](../README.md#known-constraints). In short: testnet only and unaudited; no public bundler, paymaster or SDK on Aevum yet, so the collector self-bundles and session ops forbid paymasters; N+1 wallet prompts on the wallet path; Aevum's slow, quiet blocks mean wall-clock starts and 120-second demo windows; Hardhat pinned to 2.20.1 for reproducibility, with a local proxy to fork Aevum; a token-blacklisted buyer would block foreclose.

## Roadmap

See [Roadmap in the README](../README.md#roadmap): a lender pool for "get it now", a tUSD8 paymaster, x402 checkout, QDay SDK session keys once published, permit-based catch-up payments, and mainnet after an audit.

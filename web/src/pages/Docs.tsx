import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CFG, addrUrl } from "../lib/config";
import { publicClient } from "../lib/api/live";
import { laybyAbi } from "../abi/layby";
import { Code, DocShell, H2, LearnHead, P, Table, type TocItem } from "../components/Learn";

const FEE_RECIPIENT = "0x83715b9ab6e0cfda0159c97530e9e4cfc8e7c1cf";

const TOC: TocItem[] = [
  { id: "contracts", t: "Contracts" },
  { id: "setup", t: "Set up viem" },
  { id: "abi", t: "ABI" },
  { id: "list", t: "List an item" },
  { id: "checkout", t: "Check out with signatures" },
  { id: "account", t: "Check out from a smart account" },
  { id: "pay", t: "Pay the next instalment" },
  { id: "read", t: "Read plans and history" },
  { id: "collector", t: "The collector" },
  { id: "errors", t: "Errors" },
];

const CONTRACTS: { name: string; addr: string; what: string; verified?: boolean }[] = [
  { name: "Layby", addr: CFG.layby, what: "Listings, plans, escrow and settlement", verified: true },
  { name: "LaybyAccountFactory", addr: CFG.accountFactory, what: "Deploys smart accounts with CREATE2", verified: true },
  { name: "DemoPass", addr: CFG.demoPass, what: "Open-mint ERC-721 used for demo items", verified: true },
  { name: "tUSD8", addr: CFG.token, what: "6 decimals; EIP-3009 and EIP-2612 on domain tUSD8, version 2" },
  { name: "EntryPoint v0.7", addr: CFG.entryPoint, what: "Canonical ERC-4337 EntryPoint" },
  { name: "Collector key", addr: CFG.collector, what: "Pays gas only; the session key for smart-account plans" },
  { name: "Fee recipient", addr: FEE_RECIPIENT, what: "Receives the 1% fee on paid-off plans" },
];

/** Reads bytecode for each contract and Layby's listing count, so the page shows the deployment is live. */
function useLive() {
  return useQuery({
    queryKey: ["docs-live"],
    queryFn: async () => {
      const codes = await Promise.all(CONTRACTS.slice(0, 5).map((c) => publicClient.getCode({ address: c.addr as `0x${string}` }).catch(() => undefined)));
      const count = (await publicClient.readContract({ address: CFG.layby, abi: laybyAbi, functionName: "listingCount" }).catch(() => undefined)) as bigint | undefined;
      return { codes: codes.map((c) => !!c && c !== "0x"), count };
    },
    staleTime: 60_000,
    retry: 1,
  });
}

const SETUP = `
import { createPublicClient, createWalletClient, custom, defineChain, http } from "viem";

export const aevum = defineChain({
  id: 44005,
  name: "Aevum Testnet",
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc-test.qday.info"] } },
  blockExplorers: { default: { name: "Blockscout", url: "https://explorer-test.qday.info" } },
  testnet: true,
});

export const LAYBY = "${CFG.layby}";
export const TUSD8 = "${CFG.token}";

export const pub = createPublicClient({ chain: aevum, transport: http() });
export const wallet = createWalletClient({ chain: aevum, transport: custom(window.ethereum!) });
const [me] = await wallet.requestAddresses();
`;

const ABI = `
import { parseAbi } from "viem";

export const laybyAbi = parseAbi([
  // merchant
  "function list(address nft, uint256 tokenId, uint128 price, uint16 downBps, uint8 count, uint32 interval, uint32 grace, uint16 restockBps) returns (uint256 id)",
  "function delist(uint256 id)",
  // buyer
  "function checkoutWithAuths(uint256 id, uint64 start, (uint8 v, bytes32 r, bytes32 s)[] sigs)",
  "function checkout(uint256 id, uint64 start)",
  "function payNext(uint256 id)",
  "function cancel(uint256 id)",
  // anyone
  "function collect(uint256 id)",
  "function foreclose(uint256 id)",
  // views
  "function listing(uint256 id) view returns ((address merchant, address nft, uint256 tokenId, uint128 price, uint16 downBps, uint8 count, uint32 interval, uint32 grace, uint16 restockBps))",
  "function plan(uint256 id) view returns ((address buyer, uint8 mode, uint8 status, uint64 start, uint8 paidCount, uint128 paid))",
  "function status(uint256 id) view returns (uint8)",
  "function listingCount() view returns (uint256)",
  "function amountOf(uint256 id, uint8 k) view returns (uint128)",
  "function windowOf(uint256 id, uint8 k, uint64 start) view returns (uint256 validAfter, uint256 validBefore)",
  "function nonceOf(uint256 id, uint8 k) view returns (bytes32)",
  "function nextDue(uint256 id) view returns (uint8 k, uint128 amount, uint256 validAfter, uint256 validBefore)",
  // events
  "event Listed(uint256 indexed id, address indexed merchant, address nft, uint256 tokenId, uint128 price)",
  "event PlanStarted(uint256 indexed id, address indexed buyer, uint8 mode, uint64 start)",
  "event Paid(uint256 indexed id, uint8 k, uint128 amount, address by)",
  "event PaidOff(uint256 indexed id)",
  "event Foreclosed(uint256 indexed id, uint256 refund, uint256 restock)",
  "event Cancelled(uint256 indexed id, uint256 refund, uint256 restock)",
]);
// status: 0 None, 1 Listed, 2 Active, 3 PaidOff, 4 Foreclosed, 5 Cancelled, 6 Delisted
// mode:   0 Auth (wallet, stored signatures), 1 Pull (smart account or allowance)
`;

const LIST = `
import { erc721Abi, parseUnits } from "viem";

// 1. let Layby take this one token into escrow
await wallet.writeContract({ account: me, address: nft, abi: erc721Abi, functionName: "approve", args: [LAYBY, tokenId] });

// 2. list it: 20 tUSD8, 25% down, 3 instalments 120 s apart, 120 s grace, 10% restock
const { request, result: id } = await pub.simulateContract({
  account: me, address: LAYBY, abi: laybyAbi, functionName: "list",
  args: [nft, tokenId, parseUnits("20", 6), 2500, 3, 120, 120, 1000],
});
await pub.waitForTransactionReceipt({ hash: await wallet.writeContract(request) });
// the NFT contract must be allowlisted (nftAllowed), or this reverts NftNotAllowed
`;

const CHECKOUT = `
import { domainSeparator, parseSignature } from "viem";

const tokenAbi = parseAbi([
  "function name() view returns (string)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
]);
const types = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" }, { name: "to", type: "address" },
    { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
  ],
} as const;

// the signing domain is read from the token, then checked against DOMAIN_SEPARATOR() before any prompt
const domain = {
  name: await pub.readContract({ address: TUSD8, abi: tokenAbi, functionName: "name" }),
  version: "2", chainId: 44005, verifyingContract: TUSD8,
} as const;
const onchain = await pub.readContract({ address: TUSD8, abi: tokenAbi, functionName: "DOMAIN_SEPARATOR" });
if (domainSeparator({ domain }) !== onchain) throw new Error("token domain mismatch");

// start comes from chain time; the contract accepts it within 300 s of the block time
const start = (await pub.getBlock()).timestamp;
const { count } = await pub.readContract({ address: LAYBY, abi: laybyAbi, functionName: "listing", args: [id] });

const sigs = [];
for (let k = 0; k <= count; k++) {                       // k = 0 is the down payment
  const [value, [validAfter, validBefore], nonce] = await Promise.all([
    pub.readContract({ address: LAYBY, abi: laybyAbi, functionName: "amountOf", args: [id, k] }),
    pub.readContract({ address: LAYBY, abi: laybyAbi, functionName: "windowOf", args: [id, k, start] }),
    pub.readContract({ address: LAYBY, abi: laybyAbi, functionName: "nonceOf", args: [id, k] }),
  ]);
  const sig = await wallet.signTypedData({
    account: me, domain, types, primaryType: "ReceiveWithAuthorization",
    message: { from: me, to: LAYBY, value, validAfter, validBefore, nonce },
  });
  const { r, s, yParity } = parseSignature(sig);
  sigs.push({ v: 27 + yParity, r, s });
}

// every signature is recovered and checked before anything is stored; then the down payment is taken
await wallet.writeContract({ account: me, address: LAYBY, abi: laybyAbi, functionName: "checkoutWithAuths", args: [id, start, sigs] });
`;

const ACCOUNT = `
import { encodeFunctionData, erc20Abi, toFunctionSelector } from "viem";

const accountAbi = parseAbi([
  "function executeBatch(address[] targets, bytes[] datas)",
  "function addSession(address key, (address target, bytes4 selector, uint256 planId, uint48 validAfter, uint48 validUntil, uint16 usesLeft) s)",
  "function revokeSession(address key, uint256 planId)",
]);
const factoryAbi = parseAbi(["function getAddress(address owner, uint256 salt) view returns (address)"]);

const account = await pub.readContract({ address: "${CFG.accountFactory}", abi: factoryAbi, functionName: "getAddress", args: [me, 0n] });
const l = await pub.readContract({ address: LAYBY, abi: laybyAbi, functionName: "listing", args: [id] });
const start = (await pub.getBlock()).timestamp;
const [, lastBefore] = await pub.readContract({ address: LAYBY, abi: laybyAbi, functionName: "windowOf", args: [id, l.count, start] });
const allowance = await pub.readContract({ address: TUSD8, abi: erc20Abi, functionName: "allowance", args: [account, LAYBY] });

await wallet.writeContract({
  account: me, address: account, abi: accountAbi, functionName: "executeBatch",
  args: [[TUSD8, LAYBY, account], [
    // never shrink the allowance: other plans on this account pull from it too
    encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [LAYBY, allowance + l.price] }),
    encodeFunctionData({ abi: laybyAbi, functionName: "checkout", args: [id, start] }),
    encodeFunctionData({ abi: accountAbi, functionName: "addSession", args: ["${CFG.collector}", {
      target: LAYBY, selector: toFunctionSelector("function payNext(uint256)"), planId: id,
      validAfter: Number(start) + l.interval, validUntil: Number(lastBefore), usesLeft: l.count,
    }] }),
  ]],
});
`;

const PAY = `
// the next unpaid instalment; all zeros once the plan has settled
const [k, amount, , validBefore] = await pub.readContract({ address: LAYBY, abi: laybyAbi, functionName: "nextDue", args: [id] });

const allowance = await pub.readContract({ address: TUSD8, abi: erc20Abi, functionName: "allowance", args: [me, LAYBY] });
if (allowance < amount) {
  const hash = await wallet.writeContract({ account: me, address: TUSD8, abi: erc20Abi, functionName: "approve", args: [LAYBY, allowance + amount] });
  await pub.waitForTransactionReceipt({ hash });
}
// allowed any time before validBefore; whoever pays, it counts towards the buyer's plan
await wallet.writeContract({ account: me, address: LAYBY, abi: laybyAbi, functionName: "payNext", args: [id] });
`;

const READ = `
const n = await pub.readContract({ address: LAYBY, abi: laybyAbi, functionName: "listingCount" }); // ids are 1..n
const [l, p, status] = await Promise.all([
  pub.readContract({ address: LAYBY, abi: laybyAbi, functionName: "listing", args: [id] }),
  pub.readContract({ address: LAYBY, abi: laybyAbi, functionName: "plan", args: [id] }),
  pub.readContract({ address: LAYBY, abi: laybyAbi, functionName: "status", args: [id] }),
]);
// p.paid is everything paid in so far, p.paidCount the instalments after the down payment

// one plan's history: Aevum's RPC refuses eth_getLogs ranges over 1000 blocks, so read in chunks
// from the block of the plan's start (blocks come about every second)
const logs = [];
for (let from = startBlock; from <= latest; from += 1000n) {
  logs.push(...await pub.getContractEvents({
    address: LAYBY, abi: laybyAbi, eventName: "Paid", args: { id },
    fromBlock: from, toBlock: from + 999n > latest ? latest : from + 999n,
  }));
}
`;

const ERRORS: [string, string, string][] = [
  ["NotDue", "collect at or before validAfter (so also a repeat collect, as the next payment isn't open yet), or foreclose before validBefore", "This payment isn't due yet."],
  ["WindowClosed", "collect or payNext at or after validBefore", "The time to make this payment has passed."],
  ["WrongStatus", "the call doesn't fit the state: paying a settled plan, collect on a smart-account plan, a second foreclose", "This plan or listing isn't in a state that allows that right now."],
  ["BadSignature", "a checkout signature doesn't recover to the buyer", "A signature didn't match your wallet. Nothing was paid. Please try again."],
  ["BadPlan", "listing limits broken, wrong number of signatures, or a start more than 300 s off", "Those plan settings aren't allowed. Check the number of payments, interval and grace period."],
  ["NotBuyer", "cancel from anyone but the buyer", "Only the buyer on this plan can do that."],
  ["NotMerchant", "delist from anyone but the seller", "Only the seller of this item can do that."],
  ["NftNotAllowed", "listing an NFT contract that isn't allowlisted", "Layby doesn't accept items from that collection yet."],
  ["CannotRenounce", "renounceOwnership is disabled", "n/a (owner only)"],
];

export function Docs() {
  const live = useLive();
  return (
    <div>
      <LearnHead
        title="Developer docs"
        sub={
          <>
            Build on Layby with viem: list items, check out with EIP-3009 signatures or a smart account, pay and read plans. Rules and maths are in the <Link className="link text-sea" to="/spec">spec</Link>.
          </>
        }
      />
      <DocShell toc={TOC}>
        <H2 id="contracts">Contracts</H2>
        <P>
          Aevum testnet, chain {CFG.chainId}. RPC <code>{CFG.rpc}</code>, explorer{" "}
          <a className="link text-sea" href={CFG.explorer} target="_blank" rel="noreferrer">
            Blockscout
          </a>
          , gas in tQDAY (18 decimals). Deployed at block {CFG.deployBlock.toLocaleString("en-GB")}.{" "}
          {live.data?.count != null && <span>Layby has {live.data.count.toString()} listings so far, read live.</span>}
        </P>
        <ul className="my-5 grid grid-cols-1 gap-3 sm:grid-cols-2" aria-label="Deployed contracts">
          {CONTRACTS.map((c, i) => (
            <li key={c.name} className="card min-w-0 p-4">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-display font-semibold">{c.name}</p>
                <span className="shrink-0 text-xs font-bold">
                  {i >= 5 ? (
                    <span className="text-soft">Wallet</span>
                  ) : live.isLoading ? (
                    <span className="text-soft">Checking</span>
                  ) : live.data?.codes[i] ? (
                    <span className="text-sea">Deployed</span>
                  ) : (
                    <span className="text-soft">Couldn't check</span>
                  )}
                </span>
              </div>
              <p className="text-sm text-soft">{c.what}</p>
              <a className="link mt-1 flex min-h-[40px] items-center break-all font-mono text-[0.8rem] text-sea" href={addrUrl(c.addr)} target="_blank" rel="noreferrer">
                {c.addr}
              </a>
              {c.verified && (
                <a className="link mt-1 inline-flex min-h-[40px] items-center text-sm" href={`${addrUrl(c.addr)}#code`} target="_blank" rel="noreferrer">
                  Verified source
                </a>
              )}
            </li>
          ))}
        </ul>
        <P>
          Sources: <code>contracts/Layby.sol</code> and <code>contracts/aa/LaybyAccount.sol</code> in the{" "}
          <a className="link text-sea" href="https://github.com/David07-ade/layby" target="_blank" rel="noreferrer">
            repository
          </a>
          . Amounts are tUSD8 base units (6 decimals). Plan ids are listing ids: one item, at most one plan.
        </P>

        <H2 id="setup">Set up viem</H2>
        <Code title="client.ts">{SETUP}</Code>

        <H2 id="abi">ABI</H2>
        <P>The functions and events an integration needs, as a human-readable ABI. The full ABI is in the verified source on the explorer.</P>
        <Code title="layby-abi.ts">{ABI}</Code>

        <H2 id="list">List an item</H2>
        <P>
          The item moves into the Layby contract when it's listed, so anything for sale can always be delivered. Limits: 1 to 12 instalments, an interval of at least 60 seconds, a grace period of more than 0 and at most the interval, and a restock fee of at most 2000 basis points.
        </P>
        <Code title="list.ts">{LIST}</Code>

        <H2 id="checkout">Check out with EIP-3009 signatures</H2>
        <P>
          The buyer signs one <code>ReceiveWithAuthorization</code> per payment, k = 0 to count, each for the amount, window and nonce the contract computes. Layby uses <code>receiveWithAuthorization</code> because only the payee can submit it, so nobody can redirect a signature elsewhere.
        </P>
        <Code title="checkout-wallet.ts">{CHECKOUT}</Code>
        <P>
          Because <code>start</code> is fixed before signing, finish within <code>max(30, min(240, interval − 45))</code> seconds or start over with a fresh <code>start</code>; the app restarts up to 3 times. After checkout, <code>collect(id)</code> needs no arguments: it redeems the stored signature for the next payment, only inside its window.
        </P>

        <H2 id="account">Check out from a smart account</H2>
        <P>
          One batch from the buyer's LaybyAccount: approve, check out in pull mode, and register a session for the collector's key on this plan only. The account pays its own UserOperation gas in tQDAY; the app blocks checkout below 0.02 tQDAY.
        </P>
        <Code title="checkout-account.ts">{ACCOUNT}</Code>

        <H2 id="pay">Pay the next instalment</H2>
        <Code title="pay-next.ts">{PAY}</Code>
        <P>
          To stop future payments on a wallet plan, sign <code>CancelAuthorization(authorizer, nonce)</code> on the same tUSD8 domain for each remaining <code>nonceOf(id, k)</code> and call <code>cancelAuthorization</code> on the token. To stop a smart-account plan, call <code>revokeSession(collector, id)</code> on the account.
        </P>

        <H2 id="read">Read plans and history</H2>
        <P>Every state is available from contract views. Only a plan's history needs logs.</P>
        <Code title="read.ts">{READ}</Code>

        <H2 id="collector">The collector</H2>
        <P>
          A Node process (<code>npm run collector</code>) with no database and no special role in the contracts: everything it does, anyone could do. Its key, <code>{short(CFG.collector)}</code>, holds no funds and only pays gas. Every tick (10 seconds by default) it reads <code>PlanStarted</code> logs in 1000-block chunks, decides per plan from <code>nextDue(id)</code> and chain time, sends at most one transaction, and logs one JSON line.
        </P>
        <Table
          caption="Collector decision table"
          head={["Condition, checked in order", "Action"]}
          rows={[
            [<code>validBefore == 0</code>, "Wait; the plan is settled or not active"],
            [<code>now ≥ validBefore</code>, <code>foreclose(id)</code>],
            [<code>now ≥ validBefore − 5</code>, "Wait; a collect could be mined after the window closes"],
            [<code>now ≤ validAfter</code>, "Wait until the window opens"],
            ["Wallet plan (Auth mode)", <code>collect(id)</code>],
            ["Smart-account plan with a live session for this key and plan", "Send a session-key UserOperation calling payNext(id)"],
            ["Smart-account plan, no session", "Wait; the buyer pays, or the plan forecloses"],
          ]}
        />
        <P>
          Every send is simulated first, so a revert costs no gas. UserOperations go straight to <code>EntryPoint.handleOps</code> with the collector as beneficiary, because Aevum has no public bundler yet. Running two collectors is safe: a second collect reverts <code>NotDue</code> and a second foreclose reverts <code>WrongStatus</code>. Settings: <code>COLLECTOR_KEY</code>, <code>TICK_MS</code>, <code>NETWORK</code>, <code>RPC</code>, <code>VERIFICATION_GAS</code> (at most 500000).
        </P>
        <Code title="collector log line" >{`{"t":"2026-12-07T10:02:11.000Z","id":"3","k":1,"action":"collect","tx":"0x..."}`}</Code>

        <H2 id="errors">Errors</H2>
        <P>Layby's custom errors take no arguments. The app shows the sentence in the last column.</P>
        <Table
          caption="Layby errors"
          head={["Error", "When", "What the app says"]}
          rows={ERRORS.map(([e, w, s]) => [<code>{e}</code>, <span className="text-soft">{w}</span>, s])}
        />
        <P>
          Token reverts are mapped too: a low balance becomes "Not enough tUSD8 for this payment. Top up before" the window's end; "authorization is used or canceled" becomes "That payment was already made or its authorisation was cancelled." The smart account has its own: <code>NotAllowed</code> (caller isn't the owner, the account itself or the EntryPoint), <code>BadSession</code> (an <code>addSession</code> rule failed) and <code>LengthMismatch</code> (<code>executeBatch</code> arrays differ in length).
        </P>
      </DocShell>
    </div>
  );
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

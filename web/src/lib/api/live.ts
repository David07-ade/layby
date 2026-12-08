// Live data and actions against the deployed contracts on Aevum. Ported from site/lib/api.js.
// Reads are contract views (listingCount + listing/plan/status); a plan's history is scanned from the
// block of its start time in ≤1000-block chunks filtered on the indexed plan id.
import {
  createPublicClient,
  decodeEventLog,
  http,
  numberToHex,
  pad,
  parseEther,
  toEventSelector,
  type Address,
  type Hex,
  type Log,
  type WalletClient,
  type Account,
  type Chain,
  type Transport,
} from "viem";
import { laybyAbi } from "../../abi/layby";
import { tokenAbi } from "../../abi/token";
import { accountAbi } from "../../abi/account";
import { factoryAbi } from "../../abi/factory";
import { demoPassAbi } from "../../abi/demoPass";
import { CFG, aevum } from "../config";
import { createClock, blockLowerBound, chunkRanges, planScanTime, pool, approveTarget } from "../chaintime";
import { maxSigning, windowOf, refundOf, type Listing, type Plan } from "../schedule";
import { authTypedData, CANCEL_TYPES, domainOf, splitSig, type LaybyReader, type TokenReader, type Sig } from "../sign";
import { checkoutAccountBatch, payNowBatch } from "../txplan";
import { plain } from "../errors";
import { tok, when } from "../format";
import type { AccountInfo, Api, Item, ListForm, Meta, PlanEvent, Progress, SessionRow, Steps } from "./types";

const ZERO = "0x0000000000000000000000000000000000000000";
const SCAN_PARALLEL = 6;
const PLAN_EVENTS = new Set(["PlanStarted", "Paid", "PaidOff", "Foreclosed", "Cancelled"]);
const FINAL_EVENTS = new Set(["PaidOff", "Foreclosed", "Cancelled"]);
/** topic0 of the settlement events, to stop a history scan early */
const FINAL_TOPICS = new Set(
  laybyAbi.filter((x) => x.type === "event" && FINAL_EVENTS.has(x.name)).map((x) => toEventSelector(x as never).toLowerCase()),
);

export type Wallet = WalletClient<Transport, Chain, Account>;

export const publicClient = createPublicClient({ chain: aevum, transport: http(CFG.rpc, { batch: true, retryCount: 2 }) });

const rLayby = <T>(functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ address: CFG.layby, abi: laybyAbi, functionName, args } as never) as Promise<T>;
const rToken = <T>(functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ address: CFG.token, abi: tokenAbi, functionName, args } as never) as Promise<T>;

export const laybyReader: LaybyReader = {
  address: CFG.layby,
  count: async (id) => Number((await rLayby<{ count: number }>("listing", [id])).count),
  amountOf: (id, k) => rLayby<bigint>("amountOf", [id, k]),
  windowOf: (id, k, start) => rLayby<readonly [bigint, bigint]>("windowOf", [id, k, start]),
  nonceOf: (id, k) => rLayby<Hex>("nonceOf", [id, k]),
};
export const tokenReader: TokenReader = {
  address: CFG.token,
  name: () => rToken<string>("name"),
  DOMAIN_SEPARATOR: () => rToken<Hex>("DOMAIN_SEPARATOR"),
};

export function createLiveApi(getWallet: () => Promise<Wallet>): Api {
  const clock = createClock(() => publicClient.getBlock({ blockTag: "latest" }));
  const now = () => clock.now();
  const nowSync = () => clock.nowSync();
  const metaCache = new Map<string, Meta>();
  const blockTime = new Map<number, number>();

  // ---------- one plan's event history (memory + localStorage cache; settled plans never rescanned)
  type Cache = { to: number | null; events: PlanEvent[]; done: boolean; pending: Promise<PlanEvent[]> | null };
  const evCache = new Map<number, Cache>();
  const lsKey = (id: number) => `layby.v2.events.${CFG.chainId}.${CFG.layby.toLowerCase()}.${id}`;
  const BIG = ["amount", "refund", "restock"] as const;

  function loadCached(id: number): Omit<Cache, "pending"> | null {
    try {
      const j = JSON.parse(localStorage.getItem(lsKey(id)) || "null");
      if (!j || typeof j.to !== "number" || !Array.isArray(j.events)) return null;
      const events = j.events.map((e: Record<string, unknown>) => {
        const o = { ...e } as Record<string, unknown>;
        BIG.forEach((f) => {
          if (o[f] != null) o[f] = BigInt(o[f] as string);
        });
        return o as unknown as PlanEvent;
      });
      return { to: j.to, events, done: !!j.done };
    } catch {
      return null;
    }
  }
  function saveCached(id: number, e: Cache) {
    try {
      localStorage.setItem(lsKey(id), JSON.stringify({ to: e.to, done: e.done, events: e.events }, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
    } catch {
      /* private mode or full: memory cache still works */
    }
  }
  async function timeOf(block: number) {
    if (!blockTime.has(block)) blockTime.set(block, Number((await publicClient.getBlock({ blockNumber: BigInt(block) })).timestamp));
    return blockTime.get(block)!;
  }
  const getBlockN = (n: number) => publicClient.getBlock({ blockNumber: BigInt(n) });

  function planEvents(id: number): Promise<PlanEvent[]> {
    let e = evCache.get(id);
    if (!e) {
      e = { ...(loadCached(id) || { to: null, events: [], done: false }), pending: null };
      evCache.set(id, e);
    }
    const c = e;
    if (c.done) return Promise.resolve(c.events);
    if (!c.pending) {
      c.pending = (async () => {
        const latest = await publicClient.getBlock({ blockTag: "latest" });
        if (c.to === null) {
          const start = Number((await rLayby<Plan>("plan", [BigInt(id)])).start);
          if (!start) return c.events;
          c.to = (await blockLowerBound(planScanTime(start), latest, getBlockN, CFG.deployBlock)) - 1;
          saveCached(id, c); // the start block is remembered even if the scan below is interrupted
        }
        const topic = pad(numberToHex(id), { size: 32 });
        const ranges = chunkRanges(c.to + 1, Number(latest.number));
        // scan forwards a few chunks at a time and stop once the plan has settled: nothing follows that
        const batches: Log[][] = [];
        for (let i = 0; i < ranges.length; i += SCAN_PARALLEL) {
          const part = await pool(ranges.slice(i, i + SCAN_PARALLEL), SCAN_PARALLEL, ([a, b]) =>
            publicClient.request({
              method: "eth_getLogs",
              params: [{ address: CFG.layby, topics: [null, topic], fromBlock: numberToHex(a), toBlock: numberToHex(b) }],
            }) as Promise<Log[]>,
          );
          batches.push(...part);
          if (part.some((logs) => logs.some((l) => FINAL_TOPICS.has(String(l.topics[0]).toLowerCase())))) break;
        }
        const fresh: PlanEvent[] = [];
        for (const logs of batches) {
          for (const log of logs) {
            let ev;
            try {
              ev = decodeEventLog({ abi: laybyAbi, data: log.data, topics: log.topics });
            } catch {
              continue;
            }
            if (!ev || !PLAN_EVENTS.has(ev.eventName as string)) continue;
            const a = ev.args as Record<string, unknown>;
            if (Number(a.id) !== id) continue;
            fresh.push({
              id,
              name: ev.eventName as PlanEvent["name"],
              tx: log.transactionHash as string,
              block: Number(log.blockNumber),
              time: 0,
              k: a.k != null ? Number(a.k) : null,
              amount: a.amount != null ? (a.amount as bigint) : null,
              by: ((a.by || a.buyer) as string) || null,
              mode: a.mode != null ? Number(a.mode) : null,
              refund: a.refund != null ? (a.refund as bigint) : null,
              restock: a.restock != null ? (a.restock as bigint) : null,
            });
          }
        }
        await Promise.all(fresh.map(async (f) => (f.time = await timeOf(f.block))));
        c.events.push(...fresh);
        c.to = Number(latest.number);
        c.done = c.events.some((x) => FINAL_EVENTS.has(x.name));
        saveCached(id, c);
        return c.events;
      })().finally(() => {
        c.pending = null;
      });
    }
    return c.pending;
  }

  function decodeUri(uri: string): Record<string, unknown> | null {
    try {
      if (uri.startsWith("data:application/json;base64,")) {
        const bin = atob(uri.slice(29));
        const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(bytes));
      }
      if (uri.startsWith("data:application/json,")) return JSON.parse(decodeURIComponent(uri.slice(22)));
    } catch {
      /* fall through */
    }
    return null;
  }

  async function metaOf(l: Listing): Promise<Meta> {
    const key = l.nft + ":" + l.tokenId;
    if (!metaCache.has(key)) {
      let meta: Record<string, unknown> | null = null;
      try {
        const uri = (await publicClient.readContract({ address: l.nft as Address, abi: demoPassAbi, functionName: "tokenURI", args: [l.tokenId] })) as string;
        meta = decodeUri(uri);
      } catch {
        /* not a DemoPass */
      }
      // Passes minted by the e2e scripts carry a placeholder URI with no JSON; name them plainly.
      const isPass = l.nft.toLowerCase() === CFG.demoPass.toLowerCase();
      metaCache.set(key, {
        name: (meta && String(meta.name || "").slice(0, 80)) || (isPass ? `Layby demo pass #${l.tokenId}` : `Item #${l.tokenId}`),
        kind: (meta && String(meta.kind || meta.description || "").slice(0, 80)) || (isPass ? "Event pass" : "Digital item"),
      });
    }
    return metaCache.get(key)!;
  }

  const plainListing = (l: Record<string, unknown>): Listing => ({
    merchant: l.merchant as string,
    nft: l.nft as string,
    tokenId: l.tokenId as bigint,
    price: l.price as bigint,
    downBps: Number(l.downBps),
    count: Number(l.count),
    interval: Number(l.interval),
    grace: Number(l.grace),
    restockBps: Number(l.restockBps),
  });
  const plainPlan = (p: Record<string, unknown>): Plan => ({
    buyer: p.buyer as string,
    mode: Number(p.mode),
    status: Number(p.status),
    start: Number(p.start),
    paidCount: Number(p.paidCount),
    paid: p.paid as bigint,
  });

  async function item(id: number): Promise<Item | null> {
    const bid = BigInt(id);
    const [l, p] = await Promise.all([rLayby<Record<string, unknown>>("listing", [bid]), rLayby<Record<string, unknown>>("plan", [bid])]);
    if (l.merchant === ZERO) return null;
    const listing = plainListing(l);
    const plan = plainPlan(p);
    const out: Item = { id, listing, status: plan.status, plan, meta: await metaOf(listing), stopped: false };
    if (out.status === 2 && plan.mode === 0 && plan.paidCount < listing.count) {
      try {
        const nonce = await rLayby<Hex>("nonceOf", [bid, plan.paidCount + 1]);
        out.stopped = await rToken<boolean>("authorizationState", [plan.buyer, nonce]);
      } catch {
        /* leave false */
      }
    }
    return out;
  }

  async function items(): Promise<Item[]> {
    const n = Number(await rLayby<bigint>("listingCount"));
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    const all = await pool(ids, 6, (i) => item(i).catch(() => null));
    return all.filter(Boolean) as Item[];
  }

  async function accountAddress(owner: string): Promise<string | null> {
    return (await publicClient.readContract({ address: CFG.accountFactory, abi: factoryAbi, functionName: "getAddress", args: [owner as Address, 0n] })) as string;
  }

  // ---------- writes
  async function wallet() {
    return getWallet();
  }
  /** Simulates first (so reverts come back decoded and friendly), then sends. */
  async function send(w: Wallet, req: { address: Address; abi: unknown; functionName: string; args?: unknown[]; value?: bigint }): Promise<Hex> {
    const { request } = await publicClient.simulateContract({ ...(req as object), account: w.account } as never);
    return w.writeContract(request as never);
  }
  async function viaBuyer(it: Item) {
    const w = await wallet();
    const me = w.account.address.toLowerCase();
    if (it.plan.buyer.toLowerCase() === me) return { w, account: null as Address | null };
    const addr = await accountAddress(me);
    if (addr && addr.toLowerCase() === it.plan.buyer.toLowerCase()) return { w, account: addr as Address };
    return { w, account: null as Address | null };
  }

  const api: Api = {
    mode: "live",
    now,
    nowSync,
    items,
    item,
    async events(id) {
      return (await planEvents(id)).map((e) => ({ ...e }));
    },
    async myPlans(addrs) {
      const set = new Set(addrs.filter(Boolean).map((a) => a.toLowerCase()));
      return (await items()).filter((x) => x.plan.start && set.has(x.plan.buyer.toLowerCase())).sort((a, b) => b.plan.start - a.plan.start);
    },
    async merchant(addr) {
      const me = addr.toLowerCase();
      const mine = (await items()).filter((x) => x.listing.merchant.toLowerCase() === me);
      let fee = BigInt(CFG.feeBps);
      try {
        fee = BigInt(await rLayby<number>("feeBps"));
      } catch {
        /* default */
      }
      let earned = 0n;
      let escrow = 0n;
      for (const x of mine) {
        const price = x.listing.price;
        if (x.status === 3) earned += price - (price * fee) / 10000n;
        if (x.status === 2) escrow += x.plan.paid;
        if (x.status === 4 || x.status === 5) earned += refundOf(x.listing, x.plan.paid).restock;
      }
      return { items: mine, earned, escrow, feeBps: Number(fee) };
    },
    async balance(addr) {
      const [t, g] = await Promise.all([rToken<bigint>("balanceOf", [addr]), publicClient.getBalance({ address: addr as Address })]);
      return { token: t, gas: g };
    },
    accountAddress,
    async account(owner): Promise<AccountInfo | null> {
      const address = await accountAddress(owner);
      if (!address) return null;
      const code = await publicClient.getCode({ address: address as Address });
      const deployed = !!code && code !== "0x";
      const out: AccountInfo = { address, deployed, balance: 0n, gas: 0n, committed: 0n, sessions: [] };
      if (!deployed) return out;
      [out.balance, out.gas] = await Promise.all([rToken<bigint>("balanceOf", [address]), publicClient.getBalance({ address: address as Address })]);
      const mine = (await items()).filter((x) => x.plan.start && x.plan.mode === 1 && x.plan.buyer.toLowerCase() === address.toLowerCase());
      out.committed = mine.filter((x) => x.status === 2).reduce((s, x) => s + x.listing.price - x.plan.paid, 0n);
      const key = CFG.collector;
      const t = await now();
      const found = await Promise.all(
        mine.map(async (x): Promise<SessionRow | null> => {
          const s = (await publicClient.readContract({ address: address as Address, abi: accountAbi, functionName: "sessions", args: [key, BigInt(x.id)] })) as Record<string, unknown>;
          if (s.target === ZERO) return null;
          const session = {
            target: s.target as string,
            selector: s.selector as string,
            planId: Number(s.planId),
            validAfter: Number(s.validAfter),
            validUntil: Number(s.validUntil),
            usesLeft: Number(s.usesLeft),
          };
          return { key, planId: x.id, session, active: session.usesLeft > 0 && (session.validUntil === 0 || session.validUntil > t) };
        }),
      );
      out.sessions = (found.filter(Boolean) as SessionRow[]).sort((a, b) => b.planId - a.planId);
      return out;
    },

    async checkoutWallet(L: Steps, id: number, onProgress: Progress) {
      const w = await wallet();
      const bid = BigInt(id);
      const budget = maxSigning(Number((await rLayby<{ interval: number }>("listing", [bid])).interval));
      for (let attempt = 1; ; attempt++) {
        const start = await now(); // chain time: the schedule starts as the first prompt opens
        const t0 = Date.now(); // elapsed time is local (an offset cancels out)
        const elapsed = () => (Date.now() - t0) / 1000;
        const payloads = await authTypedData({ token: tokenReader, layby: laybyReader, buyer: w.account.address, id: bid, start: BigInt(start), chainId: CFG.chainId });
        const sigs: Sig[] = [];
        let late = false;
        for (let i = 0; i < payloads.length; i++) {
          const p = payloads[i];
          const due = p.k === 0 ? "due now" : "due " + when(Number(p.message.validAfter));
          const text = `Signature ${i + 1} of ${payloads.length}: ${tok(p.message.value)}, ${due}.`;
          onProgress(i + 1, payloads.length, text);
          const raw = await L.sign(text, () => w.signTypedData({ account: w.account, domain: p.domain, types: p.types, primaryType: p.primaryType, message: p.message }));
          sigs.push(splitSig(raw));
          if (elapsed() > budget) {
            late = true;
            break;
          }
        }
        if (elapsed() > budget) late = true;
        if (!late) {
          await L.tx("Starting your plan and taking the down payment.", () =>
            send(w, { address: CFG.layby, abi: laybyAbi, functionName: "checkoutWithAuths", args: [bid, BigInt(start), sigs] }),
          );
          return { start };
        }
        if (attempt >= 3) throw plain("Signing took too long three times. Nothing was paid. Try again when you have a few minutes.");
        L.note("That took too long, so the schedule has moved. Please sign again. Nothing was paid.");
      }
    },

    async checkoutAccount(L, id) {
      const w = await wallet();
      const addr = (await accountAddress(w.account.address)) as Address;
      const it = await item(id);
      if (!it) throw plain("This item doesn't exist.");
      const l = it.listing;
      const start = await now();
      const allowance = await rToken<bigint>("allowance", [addr, CFG.layby]);
      const b = checkoutAccountBatch({
        token: CFG.token, layby: CFG.layby, account: addr, id: BigInt(id), start: BigInt(start), price: l.price,
        interval: l.interval, count: l.count, allowance, collector: CFG.collector, lastBefore: windowOf(l, l.count, start)[1],
      });
      await L.tx("Approving the plan total, starting the plan and giving the collector a key that can only pay this plan, in one transaction.", () =>
        send(w, { address: addr, abi: accountAbi, functionName: "executeBatch", args: [b.targets, b.datas] }),
      );
      return { start };
    },

    async payNow(L, it) {
      const due = (await rLayby<readonly [number, bigint, bigint, bigint]>("nextDue", [BigInt(it.id)]));
      const k = Number(due[0]);
      const amount = due[1];
      const who = await viaBuyer(it);
      const text = `Paying instalment ${k}: ${tok(amount)}.`;
      if (who.account) {
        const allowance = await rToken<bigint>("allowance", [who.account, CFG.layby]);
        const b = payNowBatch({ token: CFG.token, layby: CFG.layby, id: BigInt(it.id), amount, allowance });
        await L.tx(text, () => send(who.w, { address: who.account!, abi: accountAbi, functionName: "executeBatch", args: [b.targets, b.datas] }));
        return;
      }
      const me = who.w.account.address;
      const target = approveTarget(await rToken<bigint>("allowance", [me, CFG.layby]), amount);
      if (target !== null) {
        await L.tx(`Allowing ${tok(amount)} more for this payment.`, () => send(who.w, { address: CFG.token, abi: tokenAbi, functionName: "approve", args: [CFG.layby, target] }));
      }
      await L.tx(text, () => send(who.w, { address: CFG.layby, abi: laybyAbi, functionName: "payNext", args: [BigInt(it.id)] }));
    },

    async cancel(L, it) {
      const who = await viaBuyer(it);
      if (who.account) {
        const { encodeFunctionData } = await import("viem");
        const data = encodeFunctionData({ abi: laybyAbi, functionName: "cancel", args: [BigInt(it.id)] });
        await L.tx("Cancelling the plan.", () => send(who.w, { address: who.account!, abi: accountAbi, functionName: "execute", args: [CFG.layby, 0n, data] }));
        return;
      }
      await L.tx("Cancelling the plan.", () => send(who.w, { address: CFG.layby, abi: laybyAbi, functionName: "cancel", args: [BigInt(it.id)] }));
    },

    async stopFuture(L, it) {
      const w = await wallet();
      const me = w.account.address;
      const domain = await domainOf(tokenReader, CFG.chainId);
      const left: number[] = [];
      for (let k = it.plan.paidCount + 1; k <= it.listing.count; k++) left.push(k);
      let n = 0;
      for (const k of left) {
        n++;
        const nonce = await rLayby<Hex>("nonceOf", [BigInt(it.id), k]);
        if (await rToken<boolean>("authorizationState", [me, nonce])) {
          L.note(`Payment ${k} was already used or cancelled.`);
          continue;
        }
        const raw = await L.sign(`Cancel ${n} of ${left.length}: payment ${k}.`, () =>
          w.signTypedData({ account: w.account, domain, types: CANCEL_TYPES, primaryType: "CancelAuthorization", message: { authorizer: me, nonce } }),
        );
        const s = splitSig(raw);
        await L.tx(`Cancelling the authorisation for payment ${k}.`, () =>
          send(w, { address: CFG.token, abi: tokenAbi, functionName: "cancelAuthorization", args: [me, nonce, s.v, s.r, s.s] }),
        );
      }
    },

    async foreclose(L, it) {
      const w = await wallet();
      await L.tx("Settling the missed plan: refund to the buyer, item back to the seller.", () => send(w, { address: CFG.layby, abi: laybyAbi, functionName: "foreclose", args: [BigInt(it.id)] }));
    },
    async collect(L, it) {
      const w = await wallet();
      await L.tx("Collecting the payment that's due.", () => send(w, { address: CFG.layby, abi: laybyAbi, functionName: "collect", args: [BigInt(it.id)] }));
    },
    async delist(L, id) {
      const w = await wallet();
      await L.tx("Withdrawing the listing and returning the item to you.", () => send(w, { address: CFG.layby, abi: laybyAbi, functionName: "delist", args: [BigInt(id)] }));
    },

    async mintAndList(L, f: ListForm) {
      const w = await wallet();
      const me = w.account.address;
      if (!(await rLayby<boolean>("nftAllowed", [CFG.demoPass]))) {
        throw plain("Layby doesn't accept demo passes on this deployment yet. Nothing was minted.");
      }
      const json = JSON.stringify({ name: f.name, kind: f.kind, description: f.kind });
      const uri = "data:application/json;base64," + btoa(String.fromCharCode(...new TextEncoder().encode(json)));
      const { hash } = await L.tx(`Minting "${f.name}".`, () => send(w, { address: CFG.demoPass, abi: demoPassAbi, functionName: "mint", args: [me, uri] }));
      const rc = await publicClient.getTransactionReceipt({ hash });
      let tokenId: bigint | null = null;
      for (const log of rc.logs) {
        try {
          const ev = decodeEventLog({ abi: demoPassAbi, data: log.data, topics: log.topics });
          if (ev.eventName === "Transfer") tokenId = (ev.args as { tokenId: bigint }).tokenId;
        } catch {
          /* skip */
        }
      }
      if (tokenId == null) throw plain("Minted, but couldn't read the new item number.");
      await L.tx("Letting Layby hold the item while it's for sale.", () => send(w, { address: CFG.demoPass, abi: demoPassAbi, functionName: "approve", args: [CFG.layby, tokenId] }));
      await L.tx("Listing it.", () =>
        send(w, { address: CFG.layby, abi: laybyAbi, functionName: "list", args: [CFG.demoPass, tokenId, f.price, f.downBps, f.count, f.interval, f.grace, f.restockBps] }),
      );
    },

    async createAccount(L) {
      const w = await wallet();
      await L.tx("Creating your smart account.", () => send(w, { address: CFG.accountFactory, abi: factoryAbi, functionName: "createAccount", args: [w.account.address, 0n] }));
    },
    async fundAccount(L, address, amount) {
      const w = await wallet();
      await L.tx(`Sending ${tok(amount)} to your smart account.`, () => send(w, { address: CFG.token, abi: tokenAbi, functionName: "transfer", args: [address, amount] }));
    },
    async fundGas(L, address, wei) {
      const w = await wallet();
      await L.tx(`Sending tQDAY to your smart account for network fees.`, () => w.sendTransaction({ account: w.account, chain: aevum, to: address as Address, value: wei }));
    },
    async revokeSession(L, address, key, planId) {
      const w = await wallet();
      await L.tx(`Revoking the collector's key for plan ${planId}.`, () =>
        send(w, { address: address as Address, abi: accountAbi, functionName: "revokeSession", args: [key, BigInt(planId)] }),
      );
    },
  };
  return api;
}

export { parseEther };

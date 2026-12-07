// Demo mode (?demo=1): the same interface as the live API, served from a fixture, so every screen can
// be reviewed without a wallet. Actions are simulated. Ported from site/lib/demo.js.
import type { Hex } from "viem";
import { amountOf, rows, windowOf, refundOf, type Listing, type Plan } from "../schedule";
import { tok, when } from "../format";
import type { AccountInfo, Api, Item, PlanEvent, SessionRow, Steps } from "./types";
import { CFG } from "../config";

export const DEMO_ME = "0x5e11E7a6F0d3B1c2A4f8e9D7c6B5a4F3e2D1c0B9";
export const DEMO_ACCOUNT = "0xAcC0000000000000000000000000000000001aB5";
const SELLER = "0x9a1b2C3d4E5f60718293A4b5C6d7E8f901234567";
const COLLECTOR = CFG.collector;
const ZERO = "0x0000000000000000000000000000000000000000";
const T = 1_000_000n;
const DAY = 86400;
const WEEK = 7 * DAY;

export function createDemoApi(opts: { speed?: number } = {}): Api {
  const speed = opts.speed ?? 1;
  const t0 = Math.floor(Date.now() / 1000);
  let seq = 1;
  const fakeHash = () => ("0x" + (BigInt(t0) * 1000003n + BigInt(seq++)).toString(16).padStart(64, "d")) as Hex;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms * speed));
  const nowS = () => Math.floor(Date.now() / 1000);

  const L = (o: Partial<Listing>): Listing => ({
    merchant: SELLER, nft: "0xDe3000000000000000000000000000000000Aa55", restockBps: 1000, grace: 3 * DAY,
    tokenId: 0n, price: 0n, downBps: 2500, count: 3, interval: WEEK, ...o,
  });
  const P = (o: Partial<Plan>): Plan => ({ buyer: DEMO_ME, mode: 0, status: 2, paid: 0n, start: 0, paidCount: 0, ...o });
  const unsold = () => P({ buyer: ZERO, status: 1, start: 0, paidCount: 0 });

  const items: Item[] = [
    { id: 1, status: 1, stopped: false, meta: { name: "Lagos Tech Fest, 3-day pass", kind: "Event pass" },
      listing: L({ tokenId: 1n, price: 120n * T, downBps: 2500, count: 3, interval: WEEK }), plan: unsold() },
    { id: 2, status: 2, stopped: false, meta: { name: "Kiln Studio pro licence, 1 year", kind: "Software licence" },
      listing: L({ tokenId: 2n, price: 200n * T, downBps: 2000, count: 4, interval: WEEK }),
      plan: P({ start: t0 - 2 * WEEK - 2 * DAY, paidCount: 2, paid: 120n * T }) },
    { id: 3, status: 2, stopped: false, meta: { name: "Solidity cohort seat, January", kind: "Course seat" },
      listing: L({ tokenId: 3n, price: 90n * T, downBps: 2500, count: 3, interval: WEEK, grace: 3 * DAY }),
      plan: P({ mode: 1, buyer: DEMO_ACCOUNT, start: t0 - WEEK - DAY, paidCount: 0, paid: 22_500_000n }) },
    { id: 4, status: 3, stopped: false, meta: { name: "Field recordings sample pack", kind: "Download licence" },
      listing: L({ tokenId: 4n, price: 40n * T, downBps: 2500, count: 3, interval: 120, grace: 60 }),
      plan: P({ start: t0 - 3 * DAY, paidCount: 3, paid: 40n * T }) },
    { id: 5, status: 4, stopped: false, meta: { name: "Harbour Nights concert ticket", kind: "Event pass" },
      listing: L({ tokenId: 5n, price: 60n * T, downBps: 2500, count: 3, interval: WEEK, grace: 2 * DAY }),
      plan: P({ start: t0 - 3 * WEEK, paidCount: 1, paid: 30n * T }) },
    { id: 6, status: 1, stopped: false, meta: { name: "Demo pass, pay over 8 minutes", kind: "Event pass" },
      listing: L({ merchant: DEMO_ME, tokenId: 6n, price: 20n * T, downBps: 2500, count: 4, interval: 120, grace: 90 }), plan: unsold() },
    { id: 7, status: 3, stopped: false, meta: { name: "Night market stall pass, December", kind: "Event pass" },
      listing: L({ merchant: DEMO_ME, tokenId: 7n, price: 80n * T, downBps: 2500, count: 2, interval: WEEK }),
      plan: P({ buyer: "0x41cE7b2A9d0E3f1B6c5D4a3F2e1D0c9B8a7F6e5D", start: t0 - 3 * WEEK, paidCount: 2, paid: 80n * T }) },
    { id: 8, status: 2, stopped: false, meta: { name: "Lagos Tech Fest, workshop add-on", kind: "Event pass" },
      listing: L({ merchant: DEMO_ME, tokenId: 8n, price: 45n * T, downBps: 3000, count: 3, interval: WEEK }),
      plan: P({ buyer: "0x2Bd9e8F7a6B5c4D3e2F1a0B9c8D7e6F5a4B3c2D1", start: t0 - 9 * DAY, paidCount: 1, paid: 24n * T }) },
    { id: 9, status: 1, stopped: false, meta: { name: "Pixel Bazaar founder skin", kind: "Game item" },
      listing: L({ tokenId: 9n, price: 35n * T, downBps: 2000, count: 4, interval: WEEK, grace: 2 * DAY }), plan: unsold() },
    { id: 10, status: 1, stopped: false, meta: { name: "Product design course, spring cohort", kind: "Course seat" },
      listing: L({ tokenId: 10n, price: 240n * T, downBps: 2500, count: 6, interval: 30 * DAY, grace: 7 * DAY }), plan: unsold() },
  ];
  items.forEach((it) => (it.plan.status = it.status));

  const evlog: PlanEvent[] = [];
  const ev = (o: Partial<PlanEvent> & Pick<PlanEvent, "id" | "name" | "time">): PlanEvent => ({
    tx: fakeHash(), block: 0, k: null, amount: null, by: null, mode: null, refund: null, restock: null, ...o,
  });
  const sessions: SessionRow[] = [
    { key: COLLECTOR, planId: 3, session: { target: CFG.layby, selector: "0x5ad3c6b0", planId: 3, validAfter: t0 - DAY, validUntil: t0 + 2 * WEEK, usesLeft: 3 }, active: true },
    { key: COLLECTOR, planId: 4, session: { target: CFG.layby, selector: "0x5ad3c6b0", planId: 4, validAfter: t0 - 9 * DAY, validUntil: t0 - DAY, usesLeft: 0 }, active: false },
  ];
  let acctBalance = 67_500_000n;
  let acctGas = 12_000_000_000_000_000n; // below 0.02 tQDAY, to show the warning
  let walletBalance = 184_250_000n;

  function seed(it: Item) {
    const { listing: l, plan: p } = it;
    if (!p.start) return;
    const rs = rows(l, p, t0);
    evlog.push(ev({ id: it.id, name: "PlanStarted", time: p.start, by: p.buyer, mode: p.mode }));
    for (const r of rs)
      if (r.state === "paid")
        evlog.push(ev({ id: it.id, name: "Paid", k: r.k, amount: r.amount, time: r.k === 0 ? p.start : r.validAfter + 40, by: r.k === 0 ? p.buyer : COLLECTOR }));
    if (it.status === 3) evlog.push(ev({ id: it.id, name: "PaidOff", time: rs[rs.length - 1].validAfter + 40, tx: evlog[evlog.length - 1].tx }));
    if (it.status === 4) {
      const { refund, restock } = refundOf(l, p.paid);
      evlog.push(ev({ id: it.id, name: "Foreclosed", time: rs[p.paidCount + 1].validBefore + 300, refund, restock, by: COLLECTOR }));
    }
  }
  items.forEach(seed);

  const clone = (it: Item): Item => ({ ...it, meta: { ...it.meta }, listing: { ...it.listing }, plan: { ...it.plan } });
  const find = (id: number) => items.find((x) => x.id === Number(id));
  const mustFind = (id: number) => {
    const it = find(id);
    if (!it) throw new Error("not found");
    return it;
  };
  const fakeTx = async () => fakeHash();
  const fakeSign = async () => {
    await sleep(650);
    return ("0x" + "ab".repeat(32) + "cd".repeat(32) + "1b") as Hex;
  };
  const txStep = (Lg: Steps, text: string) => Lg.tx(text, async () => {
    await sleep(500);
    return fakeTx();
  });

  function pay(it: Item, k: number, by: string) {
    const amt = amountOf(it.listing, k);
    it.plan.paidCount = k;
    it.plan.paid += amt;
    const tx = fakeHash();
    evlog.push(ev({ id: it.id, name: "Paid", k, amount: amt, time: nowS(), tx, by }));
    if (k === it.listing.count) {
      it.status = 3;
      it.plan.status = 3;
      evlog.push(ev({ id: it.id, name: "PaidOff", time: nowS(), tx }));
    }
  }
  function settle(it: Item, status: number, name: "Foreclosed" | "Cancelled") {
    const { refund, restock } = refundOf(it.listing, it.plan.paid);
    it.status = status;
    it.plan.status = status;
    evlog.push(ev({ id: it.id, name, time: nowS(), refund, restock, by: DEMO_ME }));
  }

  const api: Api = {
    mode: "demo",
    async now() {
      return nowS();
    },
    nowSync: nowS,
    async items() {
      await sleep(120);
      return items.map(clone);
    },
    async item(id) {
      const it = find(id);
      return it ? clone(it) : null;
    },
    async events(id) {
      return evlog.filter((e) => e.id === Number(id)).sort((a, b) => a.time - b.time).map((e) => ({ ...e }));
    },
    async myPlans() {
      return items
        .filter((x) => x.plan.start && (x.plan.buyer === DEMO_ME || x.plan.buyer === DEMO_ACCOUNT))
        .map(clone)
        .sort((a, b) => b.plan.start - a.plan.start);
    },
    async merchant() {
      const mine = items.filter((x) => x.listing.merchant === DEMO_ME).map(clone);
      let earned = 0n;
      let escrow = 0n;
      for (const x of mine) {
        if (x.status === 3) earned += (x.listing.price * 99n) / 100n;
        if (x.status === 2) escrow += x.plan.paid;
        if (x.status === 4 || x.status === 5) earned += refundOf(x.listing, x.plan.paid).restock;
      }
      return { items: mine, earned, escrow, feeBps: 100 };
    },
    async balance() {
      return { token: walletBalance, gas: 2_400_000_000_000_000_000n };
    },
    async accountAddress() {
      return DEMO_ACCOUNT;
    },
    async account(): Promise<AccountInfo> {
      return {
        address: DEMO_ACCOUNT,
        deployed: true,
        balance: acctBalance,
        gas: acctGas,
        committed: items.filter((x) => x.status === 2 && x.plan.buyer === DEMO_ACCOUNT).reduce((t, x) => t + x.listing.price - x.plan.paid, 0n),
        sessions: sessions.map((s) => ({ ...s, session: { ...s.session } })),
      };
    },

    async checkoutWallet(Lg, id, onProgress) {
      const it = mustFind(id);
      const start = nowS();
      const rs = rows(it.listing, null, start);
      for (let i = 0; i < rs.length; i++) {
        const r = rs[i];
        const due = r.k === 0 ? "due now" : "due " + when(r.validAfter);
        const text = `Signature ${i + 1} of ${rs.length}: ${tok(r.amount)}, ${due}.`;
        onProgress(i + 1, rs.length, text);
        await Lg.sign(text, fakeSign);
      }
      await txStep(Lg, "Starting your plan and taking the down payment.");
      it.status = 2;
      it.plan = P({ start, paidCount: 0, paid: 0n });
      seed(it);
      it.plan.paid = rs[0].amount;
      walletBalance -= rs[0].amount;
      return { start };
    },
    async checkoutAccount(Lg, id) {
      const it = mustFind(id);
      await txStep(Lg, "Approving the plan total, starting the plan and giving the collector a key that can only pay this plan, in one transaction.");
      const start = nowS();
      it.status = 2;
      it.plan = P({ mode: 1, buyer: DEMO_ACCOUNT, start, paidCount: 0, paid: amountOf(it.listing, 0) });
      seed(it);
      acctBalance -= amountOf(it.listing, 0);
      sessions.unshift({
        key: COLLECTOR, planId: it.id, active: true,
        session: { target: CFG.layby, selector: "0x5ad3c6b0", planId: it.id, validAfter: start + it.listing.interval, validUntil: windowOf(it.listing, it.listing.count, start)[1], usesLeft: it.listing.count },
      });
      return { start };
    },
    async payNow(Lg, x) {
      const it = mustFind(x.id);
      const k = it.plan.paidCount + 1;
      await txStep(Lg, `Paying instalment ${k}: ${tok(amountOf(it.listing, k))}.`);
      pay(it, k, DEMO_ME);
    },
    async cancel(Lg, x) {
      await txStep(Lg, "Cancelling the plan.");
      settle(mustFind(x.id), 5, "Cancelled");
    },
    async stopFuture(Lg, x) {
      const it = mustFind(x.id);
      const left: number[] = [];
      for (let k = it.plan.paidCount + 1; k <= it.listing.count; k++) left.push(k);
      let n = 0;
      for (const k of left) {
        n++;
        await Lg.sign(`Cancel ${n} of ${left.length}: payment ${k}.`, fakeSign);
        await txStep(Lg, `Cancelling the authorisation for payment ${k}.`);
      }
      it.stopped = true;
    },
    async foreclose(Lg, x) {
      await txStep(Lg, "Settling the missed plan: refund to the buyer, item back to the seller.");
      settle(mustFind(x.id), 4, "Foreclosed");
    },
    async collect(Lg, x) {
      const it = mustFind(x.id);
      await txStep(Lg, "Collecting the payment that's due.");
      pay(it, it.plan.paidCount + 1, DEMO_ME);
    },
    async delist(Lg, id) {
      await txStep(Lg, "Withdrawing the listing and returning the item to you.");
      const it = mustFind(id);
      it.status = 6;
      it.plan.status = 6;
    },
    async mintAndList(Lg, f) {
      await txStep(Lg, `Minting "${f.name}".`);
      await txStep(Lg, "Letting Layby hold the item while it's for sale.");
      await txStep(Lg, "Listing it.");
      const id = items.length + 1;
      items.push({
        id, status: 1, stopped: false, meta: { name: f.name, kind: f.kind },
        listing: L({ merchant: DEMO_ME, tokenId: BigInt(id), price: f.price, downBps: f.downBps, count: f.count, interval: f.interval, grace: f.grace, restockBps: f.restockBps }),
        plan: unsold(),
      });
    },
    async createAccount(Lg) {
      await txStep(Lg, "Creating your smart account.");
    },
    async fundAccount(Lg, _address, amount) {
      await txStep(Lg, `Sending ${tok(amount)} to your smart account.`);
      acctBalance += amount;
      walletBalance -= amount;
    },
    async fundGas(Lg, _address, wei) {
      await txStep(Lg, "Sending tQDAY to your smart account for network fees.");
      acctGas += wei;
    },
    async revokeSession(Lg, _address, key, planId) {
      await txStep(Lg, `Revoking the collector's key for plan ${planId}.`);
      sessions.forEach((s) => {
        if (s.key === key && s.planId === Number(planId)) {
          s.active = false;
          s.session.usesLeft = 0;
        }
      });
    },
  };
  return api;
}

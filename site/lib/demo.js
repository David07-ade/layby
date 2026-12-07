// Demo-data mode (?demo=1): the same interface as LaybyLive, served from a fixed fixture,
// so every page can be reviewed before the contracts are deployed. Actions are simulated.
(function () {
  const ME = "0x5e11E7a6F0d3B1c2A4f8e9D7c6B5a4F3e2D1c0B9";
  const ACCOUNT = "0xAcC0000000000000000000000000000000001aB5";
  const SELLER = "0x9a1b2C3d4E5f60718293A4b5C6d7E8f901234567";
  const COLLECTOR = "0xc8Fc6f37c6840e56B31c92Caf8893AC15471E9BB";
  const T = 1_000_000n; // 1 tUSD8
  const DAY = 86400, WEEK = 7 * DAY;
  const t0 = Math.floor(Date.now() / 1000);
  let seq = 1;
  const fakeHash = () => "0x" + (BigInt(t0) * 1000003n + BigInt(seq++)).toString(16).padStart(64, "d");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const L = (o) => Object.assign({ merchant: SELLER, nft: "0xDe3000000000000000000000000000000000Aa55", restockBps: 1000, grace: 3 * DAY }, o);
  const P = (o) => Object.assign({ buyer: ME, mode: 0, status: 2, paid: 0n }, o);

  const items = [
    { id: 1, status: 1, meta: { name: "Lagos Tech Fest, 3-day pass", kind: "Event pass" },
      listing: L({ tokenId: 1n, price: 120n * T, downBps: 2500, count: 3, interval: WEEK }), plan: P({ buyer: "0x0000000000000000000000000000000000000000", status: 1, start: 0, paidCount: 0 }) },
    { id: 2, status: 2, meta: { name: "Kiln Studio pro licence, 1 year", kind: "Software licence" },
      listing: L({ tokenId: 2n, price: 200n * T, downBps: 2000, count: 4, interval: WEEK }),
      plan: P({ start: t0 - 2 * WEEK - 2 * DAY, paidCount: 2, paid: 120n * T }) },
    { id: 3, status: 2, meta: { name: "Solidity cohort seat, January", kind: "Course seat" },
      listing: L({ tokenId: 3n, price: 90n * T, downBps: 2500, count: 3, interval: WEEK, grace: 3 * DAY }),
      plan: P({ mode: 1, buyer: ACCOUNT, start: t0 - WEEK - DAY, paidCount: 0, paid: 22_500_000n }) },
    { id: 4, status: 3, meta: { name: "Field recordings sample pack", kind: "Download licence" },
      listing: L({ tokenId: 4n, price: 40n * T, downBps: 2500, count: 3, interval: 120, grace: 60 }),
      plan: P({ start: t0 - 3 * DAY, paidCount: 3, paid: 40n * T }) },
    { id: 5, status: 4, meta: { name: "Harbour Nights concert ticket", kind: "Event pass" },
      listing: L({ tokenId: 5n, price: 60n * T, downBps: 2500, count: 3, interval: WEEK, grace: 2 * DAY }),
      plan: P({ start: t0 - 3 * WEEK, paidCount: 1, paid: 30n * T }) },
    { id: 6, status: 1, meta: { name: "Demo pass, pay over 8 minutes", kind: "Event pass" },
      listing: L({ merchant: ME, tokenId: 6n, price: 20n * T, downBps: 2500, count: 4, interval: 120, grace: 90 }), plan: P({ buyer: "0x0000000000000000000000000000000000000000", status: 1, start: 0, paidCount: 0 }) },
    { id: 7, status: 3, meta: { name: "Night market stall pass, December", kind: "Event pass" },
      listing: L({ merchant: ME, tokenId: 7n, price: 80n * T, downBps: 2500, count: 2, interval: WEEK }),
      plan: P({ buyer: "0x41cE7b2A9d0E3f1B6c5D4a3F2e1D0c9B8a7F6e5D", start: t0 - 3 * WEEK, paidCount: 2, paid: 80n * T }) },
    { id: 8, status: 2, meta: { name: "Lagos Tech Fest, workshop add-on", kind: "Event pass" },
      listing: L({ merchant: ME, tokenId: 8n, price: 45n * T, downBps: 3000, count: 3, interval: WEEK }),
      plan: P({ buyer: "0x2Bd9e8F7a6B5c4D3e2F1a0B9c8D7e6F5a4B3c2D1", start: t0 - 9 * DAY, paidCount: 1, paid: 24n * T }) },
  ];
  items.forEach((it) => { it.plan.status = it.status; }); // Plan.status is the single source, as in Layby.sol
  const evlog = [];
  const sessions = [
    { key: COLLECTOR, planId: 3, session: { target: "0x1a7b000000000000000000000000000000000001", selector: "0x5ad3c6b0", planId: 3, validAfter: t0 - DAY, validUntil: t0 + 2 * WEEK, usesLeft: 3 }, active: true },
    { key: COLLECTOR, planId: 4, session: { target: "0x1a7b000000000000000000000000000000000001", selector: "0x5ad3c6b0", planId: 4, validAfter: t0 - 9 * DAY, validUntil: t0 - DAY, usesLeft: 0 }, active: false },
  ];
  let acctBalance = 67_500_000n;
  let acctGas = 12_000_000_000_000_000n; // 0.012 tQDAY: below the 0.02 the site asks for, to show the warning

  // Build a believable event history for each started plan.
  const S = window.LaybySchedule;
  function seed(it) {
    const { listing: l, plan: p } = it;
    if (!p.start) return;
    const rows = S.rows(l, p, t0);
    evlog.push({ id: it.id, name: "PlanStarted", time: p.start, tx: fakeHash(), by: p.buyer, mode: p.mode });
    for (const r of rows) if (r.state === "paid") evlog.push({ id: it.id, name: "Paid", k: r.k, amount: r.amount, time: r.k === 0 ? p.start : r.validAfter + 40, tx: fakeHash(), by: r.k === 0 ? p.buyer : COLLECTOR });
    if (it.status === 3) evlog.push({ id: it.id, name: "PaidOff", time: rows[rows.length - 1].validAfter + 40, tx: evlog[evlog.length - 1].tx });
    if (it.status === 4) {
      const restock = (BigInt(l.price) * BigInt(l.restockBps)) / 10000n;
      evlog.push({ id: it.id, name: "Foreclosed", time: rows[p.paidCount + 1].validBefore + 300, tx: fakeHash(), refund: p.paid - restock, restock, by: COLLECTOR });
    }
  }
  items.forEach(seed);

  const clone = (it) => JSON.parse(JSON.stringify(it, (k, v) => (typeof v === "bigint" ? { $b: v.toString() } : v)),
    (k, v) => (v && typeof v === "object" && "$b" in v ? BigInt(v.$b) : v));
  const find = (id) => items.find((x) => x.id === Number(id));
  const nowS = () => Math.floor(Date.now() / 1000);

  function fakeTx() {
    const hash = fakeHash();
    return { hash, wait: async () => { await sleep(900); return { status: 1, logs: [] }; } };
  }
  async function fakeSign() { await sleep(650); return "0x" + "ab".repeat(32) + "cd".repeat(32) + "1b"; }

  function pay(it, k, by) {
    const amt = S.amountOf(it.listing, k);
    it.plan.paidCount = k;
    it.plan.paid = BigInt(it.plan.paid) + amt;
    const tx = fakeHash();
    evlog.push({ id: it.id, name: "Paid", k, amount: amt, time: nowS(), tx, by });
    if (k === it.listing.count) { it.status = 3; it.plan.status = 3; evlog.push({ id: it.id, name: "PaidOff", time: nowS(), tx }); }
  }
  function settle(it, status, name) {
    const restockFull = (BigInt(it.listing.price) * BigInt(it.listing.restockBps)) / 10000n;
    const paid = BigInt(it.plan.paid);
    const restock = restockFull < paid ? restockFull : paid;
    it.status = status; it.plan.status = status;
    evlog.push({ id: it.id, name, time: nowS(), tx: fakeHash(), refund: paid - restock, restock, by: ME });
  }

  window.LaybyDemo = {
    mode: "demo", me: ME,
    async now() { return nowS(); },
    nowSync() { return nowS(); },
    async listings() { return items.filter((x) => x.status === 1).map(clone); },
    async item(id) { const it = find(id); return it ? clone(it) : null; },
    async events(id) { return evlog.filter((e) => e.id === Number(id)).sort((a, b) => a.time - b.time).map((e) => Object.assign({ block: 0 }, e)); },
    async paidTx(id) { const m = {}; evlog.forEach((e) => { if (e.id === Number(id) && e.name === "Paid") m[e.k] = e.tx; }); return m; },
    async myPlans() {
      return items.filter((x) => x.plan.start && (x.plan.buyer === ME || x.plan.buyer === ACCOUNT)).map(clone).sort((a, b) => b.plan.start - a.plan.start);
    },
    async merchant() {
      const mine = items.filter((x) => x.listing.merchant === ME).map(clone);
      let earned = 0n, escrow = 0n;
      for (const x of mine) {
        if (x.status === 3) earned += BigInt(x.listing.price) * 99n / 100n;
        if (x.status === 2) escrow += BigInt(x.plan.paid);
        if (x.status === 4 || x.status === 5) { const e = evlog.find((v) => v.id === x.id && v.restock != null); if (e) earned += e.restock; }
      }
      return { items: mine, earned, escrow, feeBps: 100 };
    },
    async balance() { return { token: 184_250_000n, gas: 2_400_000_000_000_000_000n }; },
    async accountAddress() { return ACCOUNT; },
    async account() { return { address: ACCOUNT, deployed: true, balance: acctBalance, gas: acctGas, committed: items.filter((x) => x.status === 2 && x.plan.buyer === ACCOUNT).reduce((t, x) => t + BigInt(x.listing.price) - BigInt(x.plan.paid), 0n), sessions: sessions.map((s) => Object.assign({}, s, { session: Object.assign({}, s.session) })) }; },
    async feeBps() { return 100; },

    async checkoutWallet(Lg, id, onProgress) {
      const it = find(id);
      const start = nowS();
      const rows = S.rows(it.listing, null, start);
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const due = r.k === 0 ? "due now" : "due " + window.LaybyFormat.when(r.validAfter);
        const text = `Signature ${i + 1} of ${rows.length}: ${window.LaybyUI.tok(r.amount)}, ${due}.`;
        if (onProgress) onProgress(i + 1, rows.length, text);
        await Lg.sign(text, fakeSign);
      }
      await Lg.tx("Starting your plan and taking the down payment.", async () => fakeTx());
      it.status = 2;
      it.plan = P({ start, paidCount: 0, paid: 0n });
      seed(it);
      it.plan.paid = rows[0].amount;
    },
    async checkoutAccount(Lg, id) {
      const it = find(id);
      await Lg.tx("Approving the plan total, starting the plan and giving the collector a key that can only pay this plan, in one transaction.", async () => fakeTx());
      const start = nowS();
      it.status = 2;
      it.plan = P({ mode: 1, buyer: ACCOUNT, start, paidCount: 0, paid: S.amountOf(it.listing, 0) });
      seed(it);
      sessions.unshift({ key: COLLECTOR, planId: it.id, session: { target: "0x1a7b000000000000000000000000000000000001", selector: "0x5ad3c6b0", planId: it.id, validAfter: start + it.listing.interval, validUntil: S.windowOf(it.listing, it.listing.count, start)[1], usesLeft: it.listing.count }, active: true });
    },
    async payNow(Lg, x) {
      const it = find(x.id);
      const k = it.plan.paidCount + 1;
      await Lg.tx(`Paying instalment ${k}: ${window.LaybyUI.tok(S.amountOf(it.listing, k))}.`, async () => fakeTx());
      pay(it, k, ME);
    },
    async cancel(Lg, x) { await Lg.tx("Cancelling the plan.", async () => fakeTx()); settle(find(x.id), 5, "Cancelled"); },
    async stopFuture(Lg, x) {
      const it = find(x.id);
      const left = [];
      for (let k = it.plan.paidCount + 1; k <= it.listing.count; k++) left.push(k);
      let n = 0;
      for (const k of left) {
        n++;
        await Lg.sign(`Cancel ${n} of ${left.length}: payment ${k}.`, fakeSign);
        await Lg.tx(`Cancelling the authorisation for payment ${k}.`, async () => fakeTx());
      }
      it.stopped = true;
    },
    async foreclose(Lg, x) { await Lg.tx("Settling the missed plan: refund to the buyer, item back to the seller.", async () => fakeTx()); settle(find(x.id), 4, "Foreclosed"); },
    async collect(Lg, x) { const it = find(x.id); await Lg.tx("Collecting the payment that's due.", async () => fakeTx()); pay(it, it.plan.paidCount + 1, ME); },
    async delist(Lg, id) { await Lg.tx("Withdrawing the listing and returning the item to you.", async () => fakeTx()); const it = find(id); it.status = 6; it.plan.status = 6; },
    async mintAndList(Lg, f) {
      await Lg.tx(`Minting "${f.name}".`, async () => fakeTx());
      await Lg.tx("Letting Layby hold the item while it's for sale.", async () => fakeTx());
      await Lg.tx("Listing it.", async () => fakeTx());
      const id = items.length + 1;
      items.push({ id, status: 1, meta: { name: f.name, kind: f.kind },
        listing: L({ merchant: ME, tokenId: BigInt(id), price: f.price, downBps: f.downBps, count: f.count, interval: f.interval, grace: f.grace, restockBps: f.restockBps }),
        plan: P({ buyer: "0x0000000000000000000000000000000000000000", status: 1, start: 0, paidCount: 0 }) });
    },
    async createAccount(Lg) { await Lg.tx("Creating your smart account.", async () => fakeTx()); },
    async fundAccount(Lg, address, amount) { await Lg.tx(`Sending ${window.LaybyUI.tok(amount)} to your smart account.`, async () => fakeTx()); acctBalance += amount; },
    async fundGas(Lg, address, wei) {
      await Lg.tx(`Sending ${ethers.formatEther(wei)} tQDAY to your smart account for network fees.`, async () => fakeTx());
      acctGas += wei;
    },
    async revokeSession(Lg, address, key, planId) {
      await Lg.tx(`Revoking the collector's key for plan ${planId}.`, async () => fakeTx());
      sessions.forEach((s) => { if (s.key === key && s.planId === Number(planId)) { s.active = false; s.session.usesLeft = 0; } });
    },
  };

  // sign.js belongs to another lane; in demo mode nothing signs for real, so stub it if it's missing.
  if (!window.LaybySign) window.LaybySign = { authTypedData: async () => [], signAuths: async () => [] };
})();

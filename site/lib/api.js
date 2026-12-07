// Live data and actions against the deployed contracts. demo.js provides the same interface from a fixture.
(function () {
  const cfg = () => window.LAYBY;
  const C = () => window.LaybyChain;
  const ABI = () => window.LaybyABI;
  const S = () => window.LaybySchedule;
  const ZERO = "0x0000000000000000000000000000000000000000";
  const T = () => window.LaybyChainTime;
  const TX = () => window.LaybyTxPlan;
  const SCAN_PARALLEL = 6;
  const PLAN_EVENTS = new Set(["PlanStarted", "Paid", "PaidOff", "Foreclosed", "Cancelled"]);
  const FINAL_EVENTS = new Set(["PaidOff", "Foreclosed", "Cancelled"]);

  const rd = (addr, abi) => new ethers.Contract(addr, abi, C().read());
  const wr = async (addr, abi) => new ethers.Contract(addr, abi, await C().signer());
  const layby = () => rd(cfg().layby, ABI().layby);
  const token = () => rd(cfg().token, ABI().token);
  const iface = () => new ethers.Interface(ABI().layby);

  const metaCache = new Map();
  const blockTime = new Map();

  // Chain time: the visitor's clock minus its measured skew to the latest block (chaintime.js).
  // The local clock alone is never used to pick or compare times.
  let clock = null;
  const theClock = () => clock || (clock = T().createClock(() => C().read().getBlock("latest")));
  const now = () => theClock().now();
  const nowSync = () => theClock().nowSync();

  // ---------- one plan's event history ----------
  // Never scanned from deployBlock: the scan starts at the block of the plan's start time (found by
  // a ~1 block/s guess and a binary search), filters on the indexed plan id, runs 1000-block chunks
  // a few at a time, and is cached in memory and localStorage. A settled plan is never rescanned.
  const evCache = new Map(); // id → { to, events, done, pending }
  const lsKey = (id) => `layby.events.${cfg().chainId}.${String(cfg().layby).toLowerCase()}.${id}`;
  const BIG = ["amount", "refund", "restock"];

  function loadCached(id) {
    try {
      const j = JSON.parse(localStorage.getItem(lsKey(id)) || "null");
      if (!j || typeof j.to !== "number" || !Array.isArray(j.events)) return null;
      const events = j.events.map((e) => { const o = Object.assign({}, e); BIG.forEach((f) => { if (o[f] != null) o[f] = BigInt(o[f]); }); return o; });
      return { to: j.to, events, done: !!j.done };
    } catch (_) { return null; }
  }

  function saveCached(id, e) {
    try {
      localStorage.setItem(lsKey(id), JSON.stringify({ to: e.to, done: e.done, events: e.events }, (k, v) => (typeof v === "bigint" ? v.toString() : v)));
    } catch (_) { /* private mode or full: memory cache still works */ }
  }

  function planEvents(id) {
    id = Number(id);
    let e = evCache.get(id);
    if (!e) { e = Object.assign(loadCached(id) || { to: null, events: [], done: false }, { pending: null }); evCache.set(id, e); }
    if (e.done) return Promise.resolve(e.events);
    if (!e.pending) {
      e.pending = (async () => {
        const p = C().read();
        const latest = await p.getBlock("latest");
        if (e.to === null) {
          const start = Number((await layby().plan(id)).start);
          if (!start) return e.events; // not started: no history yet
          const floor = Number(cfg().deployBlock) || 0;
          e.to = (await T().blockAtOrBefore(T().planScanTime(start), latest, (n) => p.getBlock(n), floor)) - 1;
        }
        const topic = ethers.zeroPadValue(ethers.toBeHex(id), 32);
        const ranges = T().chunkRanges(e.to + 1, Number(latest.number));
        const batches = await T().pool(ranges, SCAN_PARALLEL, ([a, b]) =>
          p.getLogs({ address: cfg().layby, topics: [null, topic], fromBlock: a, toBlock: b }));
        const I = iface();
        const fresh = [];
        for (const logs of batches) {
          for (const log of logs) {
            let ev;
            try { ev = I.parseLog(log); } catch (_) { continue; }
            if (!ev || !PLAN_EVENTS.has(ev.name) || Number(ev.args.id) !== id) continue;
            const a = ev.args;
            fresh.push({
              name: ev.name, tx: log.transactionHash, block: log.blockNumber, time: 0,
              k: a.k != null ? Number(a.k) : null,
              amount: a.amount != null ? a.amount : null,
              by: a.by || a.buyer || null,
              mode: a.mode != null ? Number(a.mode) : null,
              refund: a.refund != null ? a.refund : null,
              restock: a.restock != null ? a.restock : null,
            });
          }
        }
        await Promise.all(fresh.map(async (f) => { f.time = await timeOf(f.block); }));
        e.events.push(...fresh);
        e.to = Number(latest.number);
        e.done = e.events.some((x) => FINAL_EVENTS.has(x.name));
        saveCached(id, e);
        return e.events;
      })().finally(() => { e.pending = null; });
    }
    return e.pending;
  }

  async function timeOf(block) {
    if (!blockTime.has(block)) blockTime.set(block, Number((await C().read().getBlock(block)).timestamp));
    return blockTime.get(block);
  }

  function decodeUri(uri) {
    try {
      if (uri.startsWith("data:application/json;base64,")) {
        const bin = atob(uri.slice(29));
        const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(bytes));
      }
      if (uri.startsWith("data:application/json,")) return JSON.parse(decodeURIComponent(uri.slice(22)));
    } catch (_) { /* fall through */ }
    return null;
  }

  async function metaOf(l) {
    const key = l.nft + ":" + l.tokenId;
    if (!metaCache.has(key)) {
      let meta = null;
      try { meta = decodeUri(await rd(l.nft, ABI().demoPass).tokenURI(l.tokenId)); } catch (_) { /* not a DemoPass */ }
      metaCache.set(key, {
        name: (meta && String(meta.name || "").slice(0, 80)) || `Item #${l.tokenId}`,
        kind: (meta && String(meta.kind || meta.description || "").slice(0, 80)) || "Digital item",
      });
    }
    return metaCache.get(key);
  }

  const plain = (l) => ({
    merchant: l.merchant, nft: l.nft, tokenId: l.tokenId, price: l.price, downBps: Number(l.downBps),
    count: Number(l.count), interval: Number(l.interval), grace: Number(l.grace), restockBps: Number(l.restockBps),
  });
  const plainPlan = (p) => ({
    buyer: p.buyer, mode: Number(p.mode), status: Number(p.status), start: Number(p.start),
    paidCount: Number(p.paidCount), paid: p.paid,
  });

  async function item(id) {
    const c = layby();
    const [l, st, p] = await Promise.all([c.listing(id), c.status(id), c.plan(id)]);
    if (l.merchant === ZERO) return null;
    const listing = plain(l);
    const plan = plainPlan(p);
    const out = { id: Number(id), listing, status: Number(st), plan, meta: await metaOf(listing), stopped: false };
    // Durable "stopped" state: the next instalment's authorisation was cancelled in the token itself.
    if (out.status === 2 && plan.mode === 0 && plan.paidCount < listing.count) {
      try {
        const nonce = await c.nonceOf(id, plan.paidCount + 1);
        out.stopped = await token().authorizationState(plan.buyer, nonce);
      } catch (_) { /* leave false */ }
    }
    return out;
  }

  async function allItems() {
    const n = Number(await layby().listingCount());
    const ids = [];
    for (let i = 1; i <= n; i++) ids.push(i); // ids start at 1; listingCount() is the last id
    const items = await Promise.all(ids.map((i) => item(i).catch(() => null)));
    return items.filter(Boolean);
  }

  async function listings() {
    return (await allItems()).filter((x) => x.status === 1);
  }

  // Event history for one plan, oldest first, with block times.
  async function events(id) {
    return (await planEvents(id)).map((e) => Object.assign({}, e));
  }

  async function paidTx(id) {
    const map = {};
    for (const e of await planEvents(id)) if (e.name === "Paid") map[e.k] = e.tx;
    return map;
  }

  // Plans bought by any of `addrs`: contract views only (listingCount + listing/plan/status).
  async function myPlans(addrs) {
    const set = new Set(addrs.filter(Boolean).map((a) => a.toLowerCase()));
    return (await allItems())
      .filter((x) => x.plan.start && set.has(String(x.plan.buyer).toLowerCase()))
      .sort((a, b) => b.plan.start - a.plan.start);
  }

  async function feeBps() {
    try { return Number(await layby().feeBps()); } catch (_) { return 100; }
  }

  async function merchant(addr) {
    const me = addr.toLowerCase();
    const mine = (await allItems()).filter((x) => x.listing.merchant.toLowerCase() === me);
    const fee = BigInt(await feeBps());
    let earned = 0n, escrow = 0n;
    for (const x of mine) {
      const price = BigInt(x.listing.price);
      if (x.status === 3) earned += price - (price * fee) / 10000n;
      if (x.status === 2) escrow += BigInt(x.plan.paid);
      if (x.status === 4 || x.status === 5) {
        // same as Layby._unwind: restock = min(price × restockBps / 10000, paid)
        const full = (price * BigInt(x.listing.restockBps)) / 10000n;
        const paid = BigInt(x.plan.paid);
        earned += full < paid ? full : paid;
      }
    }
    return { items: mine, earned, escrow, feeBps: Number(fee) };
  }

  async function balance(addr) {
    const [t, g] = await Promise.all([token().balanceOf(addr), C().read().getBalance(addr)]);
    return { token: t, gas: g };
  }

  async function accountAddress(owner) {
    if (!cfg().accountFactory) return null;
    return rd(cfg().accountFactory, ABI().factory).getFunction("getAddress")(owner, 0);
  }

  async function account(owner) {
    const address = await accountAddress(owner);
    if (!address) return null;
    const code = await C().read().getCode(address);
    const deployed = code && code !== "0x";
    const out = { address, deployed, balance: 0n, gas: 0n, committed: 0n, sessions: [] };
    if (!deployed) return out;
    [out.balance, out.gas] = await Promise.all([token().balanceOf(address), C().read().getBalance(address)]);
    // Sessions are per (key, plan). The site only ever adds the collector's key, so read
    // sessions(collector, id) for each plan this account has started: views only, no log scan.
    const mine = (await allItems()).filter((x) => x.plan.start && x.plan.mode === 1 && x.plan.buyer.toLowerCase() === address.toLowerCase());
    // tUSD8 the account still owes its running plans (it must stay there for the collector).
    out.committed = mine.filter((x) => x.status === 2).reduce((sum, x) => sum + BigInt(x.listing.price) - BigInt(x.plan.paid), 0n);
    const key = cfg().collector;
    if (!key) return out;
    const acct = rd(address, ABI().account);
    const t = await now();
    const found = await Promise.all(mine.map(async (x) => {
      const s = await acct.sessions(key, x.id);
      if (s.target === ZERO) return null; // never added for this plan
      const session = { target: s.target, selector: s.selector, planId: Number(s.planId), validAfter: Number(s.validAfter), validUntil: Number(s.validUntil), usesLeft: Number(s.usesLeft) };
      // validUntil 0 means the key has no end date.
      return { key, planId: x.id, session, active: session.usesLeft > 0 && (session.validUntil === 0 || session.validUntil > t) };
    }));
    out.sessions = found.filter(Boolean).sort((a, b) => b.planId - a.planId);
    return out;
  }

  // ---------- actions: each takes the log L from LaybyUI.act ----------

  async function checkoutWallet(L, id, onProgress) {
    const signer = await C().signer();
    const tk = await wr(cfg().token, ABI().token);
    const lb = await wr(cfg().layby, ABI().layby);
    const budget = S().maxSigning((await layby().listing(id)).interval);
    for (let attempt = 1; ; attempt++) {
      const start = await now(); // chain time: the schedule starts as the first prompt opens
      const t0 = Date.now(); // elapsed time is measured locally (a clock offset cancels out)
      const elapsed = () => (Date.now() - t0) / 1000;
      const payloads = await window.LaybySign.authTypedData(ethers, { token: tk, buyer: signer, layby: lb, id, start, chainId: cfg().chainId });
      const sigs = [];
      let late = false;
      for (let i = 0; i < payloads.length; i++) {
        const p = payloads[i];
        const due = p.k === 0 ? "due now" : "due " + window.LaybyFormat.when(p.message.validAfter);
        const text = `Signature ${i + 1} of ${payloads.length}: ${window.LaybyUI.tok(p.message.value)}, ${due}.`;
        if (onProgress) onProgress(i + 1, payloads.length, text);
        const raw = await L.sign(text, () => signer.signTypedData(p.domain, p.types, p.message));
        const sig = ethers.Signature.from(raw);
        sigs.push({ v: sig.v, r: sig.r, s: sig.s });
        if (elapsed() > budget) { late = true; break; }
      }
      // Re-check right before submitting.
      if (elapsed() > budget) late = true;
      if (!late) {
        await L.tx("Starting your plan and taking the down payment.", () => lb.checkoutWithAuths(id, start, sigs));
        return;
      }
      if (attempt >= 3) throw window.LaybyErrors.plain("Signing took too long three times. Nothing was paid. Try again when you have a few minutes.");
      L.note("That took too long, so the schedule has moved. Please sign again. Nothing was paid.");
    }
  }

  async function checkoutAccount(L, id) {
    const signer = await C().signer();
    const me = await signer.getAddress();
    const addr = await accountAddress(me);
    const it = await item(id);
    const l = it.listing;
    const start = await now();
    // Approve on top of what is already approved: other plans on this account still need theirs.
    const allowance = await token().allowance(addr, cfg().layby);
    const b = TX().checkoutAccountBatch(ethers, ABI(), {
      token: cfg().token, layby: cfg().layby, account: addr, id, start, listing: l, allowance,
      collector: cfg().collector, lastBefore: S().windowOf(l, l.count, start)[1],
    });
    if (!b.session) L.note("No collector key is configured, so you'll pay each instalment yourself from this page.");
    const acct = new ethers.Contract(addr, ABI().account, signer);
    await L.tx("Approving the plan total, starting the plan and giving the collector a key that can only pay this plan, in one transaction.",
      () => acct.executeBatch(b.targets, b.datas));
  }

  // Runs layby.<fn>(id) either from the wallet or through the buyer's smart account.
  async function viaBuyer(it, fnName, args) {
    const signer = await C().signer();
    const me = (await signer.getAddress()).toLowerCase();
    if (it.plan.buyer.toLowerCase() === me) return { signer, direct: true };
    const addr = await accountAddress(me);
    if (addr && addr.toLowerCase() === it.plan.buyer.toLowerCase()) {
      return { signer, account: new ethers.Contract(addr, ABI().account, signer), addr };
    }
    return { signer, direct: true };
  }

  async function payNow(L, it) {
    const due = await layby().nextDue(it.id);
    const amount = due.amount;
    const who = await viaBuyer(it);
    const text = `Paying instalment ${Number(due.k)}: ${window.LaybyUI.tok(amount)}.`;
    if (who.account) {
      // Never shrink the account's allowance: the collector's later payments pull from it.
      const allowance = await token().allowance(who.addr, cfg().layby);
      const b = TX().payNowBatch(ethers, ABI(), { token: cfg().token, layby: cfg().layby, id: it.id, amount, allowance });
      return L.tx(text, () => who.account.executeBatch(b.targets, b.datas));
    }
    const me = await who.signer.getAddress();
    const tk = new ethers.Contract(cfg().token, ABI().token, who.signer);
    const target = T().approveTarget(await tk.allowance(me, cfg().layby), amount);
    if (target !== null) {
      await L.tx(`Allowing ${window.LaybyUI.tok(amount)} more for this payment.`, () => tk.approve(cfg().layby, target));
    }
    const lb = new ethers.Contract(cfg().layby, ABI().layby, who.signer);
    return L.tx(text, () => lb.payNext(it.id));
  }

  async function cancel(L, it) {
    const who = await viaBuyer(it);
    const LI = new ethers.Interface(ABI().layby);
    if (who.account) return L.tx("Cancelling the plan.", () => who.account.execute(cfg().layby, 0, LI.encodeFunctionData("cancel", [it.id])));
    const lb = new ethers.Contract(cfg().layby, ABI().layby, who.signer);
    return L.tx("Cancelling the plan.", () => lb.cancel(it.id));
  }

  async function stopFuture(L, it) {
    const signer = await C().signer();
    const me = await signer.getAddress();
    const tk = new ethers.Contract(cfg().token, ABI().token, signer);
    const lb = layby();
    // Same domain as checkout signing (sign.js checks it against the token's DOMAIN_SEPARATOR).
    const domain = await window.LaybySign.domainOf(ethers, tk, cfg().chainId);
    const types = { CancelAuthorization: [{ name: "authorizer", type: "address" }, { name: "nonce", type: "bytes32" }] };
    const left = [];
    for (let k = it.plan.paidCount + 1; k <= it.listing.count; k++) left.push(k);
    let n = 0;
    for (const k of left) {
      n++;
      const nonce = await lb.nonceOf(it.id, k);
      if (await tk.authorizationState(me, nonce)) { L.note(`Payment ${k} was already used or cancelled.`); continue; }
      const raw = await L.sign(`Cancel ${n} of ${left.length}: payment ${k}.`, () => signer.signTypedData(domain, types, { authorizer: me, nonce }));
      const sig = ethers.Signature.from(raw);
      await L.tx(`Cancelling the authorisation for payment ${k}.`, () => tk.cancelAuthorization(me, nonce, sig.v, sig.r, sig.s));
    }
  }

  async function anyone(L, fnName, text, id) {
    const lb = await wr(cfg().layby, ABI().layby);
    return L.tx(text, () => lb[fnName](id));
  }
  const foreclose = (L, it) => anyone(L, "foreclose", "Settling the missed plan: refund to the buyer, item back to the seller.", it.id);
  const collect = (L, it) => anyone(L, "collect", "Collecting the payment that's due.", it.id);
  const delist = (L, id) => anyone(L, "delist", "Withdrawing the listing and returning the item to you.", id);

  async function mintAndList(L, f) {
    const signer = await C().signer();
    const me = await signer.getAddress();
    if (!(await layby().nftAllowed(cfg().demoPass))) {
      throw window.LaybyErrors.plain("Layby doesn't accept demo passes on this deployment yet. Nothing was minted.");
    }
    const pass = new ethers.Contract(cfg().demoPass, ABI().demoPass, signer);
    const json = JSON.stringify({ name: f.name, kind: f.kind, description: f.kind });
    const uri = "data:application/json;base64," + btoa(String.fromCharCode(...new TextEncoder().encode(json)));
    const rc = await L.tx(`Minting "${f.name}".`, () => pass.mint(me, uri));
    let tokenId = null;
    for (const log of rc.logs) {
      try { const ev = pass.interface.parseLog(log); if (ev && ev.name === "Transfer") tokenId = ev.args.tokenId; } catch (_) { /* skip */ }
    }
    if (tokenId == null) throw window.LaybyErrors.plain("Minted, but couldn't read the new item number.");
    await L.tx("Letting Layby hold the item while it's for sale.", () => pass.approve(cfg().layby, tokenId));
    const lb = new ethers.Contract(cfg().layby, ABI().layby, signer);
    await L.tx("Listing it.", () => lb.list(cfg().demoPass, tokenId, f.price, f.downBps, f.count, f.interval, f.grace, f.restockBps));
  }

  async function createAccount(L) {
    const signer = await C().signer();
    const f = new ethers.Contract(cfg().accountFactory, ABI().factory, signer);
    return L.tx("Creating your smart account.", async () => f.createAccount(await signer.getAddress(), 0));
  }

  async function fundAccount(L, address, amount) {
    const tk = await wr(cfg().token, ABI().token);
    return L.tx(`Sending ${window.LaybyUI.tok(amount)} to your smart account.`, () => tk.transfer(address, amount));
  }

  async function fundGas(L, address, wei) {
    const signer = await C().signer();
    return L.tx(`Sending ${ethers.formatEther(wei)} tQDAY to your smart account for network fees.`,
      () => signer.sendTransaction({ to: address, value: wei }));
  }

  async function revokeSession(L, address, key, planId) {
    const acct = await wr(address, ABI().account);
    return L.tx(`Revoking the collector's key for plan ${planId}.`, () => acct.revokeSession(key, planId));
  }

  window.LaybyLive = {
    mode: "live", now, nowSync, listings, item, events, paidTx, myPlans, merchant, balance, account, accountAddress, feeBps,
    checkoutWallet, checkoutAccount, payNow, cancel, stopFuture, foreclose, collect, delist, mintAndList,
    createAccount, fundAccount, fundGas, revokeSession,
  };
})();

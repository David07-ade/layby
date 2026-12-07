// Live data and actions against the deployed contracts. demo.js provides the same interface from a fixture.
(function () {
  const cfg = () => window.LAYBY;
  const C = () => window.LaybyChain;
  const ABI = () => window.LaybyABI;
  const S = () => window.LaybySchedule;
  const ZERO = "0x0000000000000000000000000000000000000000";
  const CHUNK = 9000;

  const rd = (addr, abi) => new ethers.Contract(addr, abi, C().read());
  const wr = async (addr, abi) => new ethers.Contract(addr, abi, await C().signer());
  const layby = () => rd(cfg().layby, ABI().layby);
  const token = () => rd(cfg().token, ABI().token);
  const iface = () => new ethers.Interface(ABI().layby);

  const metaCache = new Map();
  const blockTime = new Map();
  const logCache = new Map(); // address → { to, logs }

  // Wall-clock seconds. Aevum blocks can be a minute or more apart, so the latest block's time is often stale.
  async function now() {
    return Math.floor(Date.now() / 1000);
  }

  // All logs for an address, scanned in chunks from deployBlock and cached for the session.
  // Concurrent callers share one in-flight scan, so chunks are never appended twice.
  function logsOf(address) {
    let entry = logCache.get(address);
    if (!entry) { entry = { to: null, logs: [], pending: null }; logCache.set(address, entry); }
    if (!entry.pending) {
      entry.pending = (async () => {
        const p = C().read();
        const latest = await p.getBlockNumber();
        if (entry.to === null) entry.to = (Number(cfg().deployBlock) || Math.max(0, latest - 200000)) - 1;
        for (let a = entry.to + 1; a <= latest; a += CHUNK) {
          const b = Math.min(latest, a + CHUNK - 1);
          const got = await p.getLogs({ address, fromBlock: a, toBlock: b });
          entry.logs.push(...got);
          entry.to = b;
        }
        return entry.logs;
      })().finally(() => { entry.pending = null; });
    }
    return entry.pending;
  }

  async function laybyEvents() {
    const I = iface();
    const out = [];
    for (const log of await logsOf(cfg().layby)) {
      let ev;
      try { ev = I.parseLog(log); } catch (_) { continue; }
      if (!ev) continue;
      out.push({ name: ev.name, args: ev.args, id: Number(ev.args.id), tx: log.transactionHash, block: log.blockNumber });
    }
    return out;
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
    const evs = (await laybyEvents()).filter((e) => e.id === Number(id));
    return Promise.all(evs.map(async (e) => ({
      name: e.name, tx: e.tx, block: e.block, time: await timeOf(e.block),
      k: e.args.k != null ? Number(e.args.k) : null,
      amount: e.args.amount != null ? e.args.amount : null,
      by: e.args.by || e.args.buyer || null,
      mode: e.args.mode != null ? Number(e.args.mode) : null,
      refund: e.args.refund != null ? e.args.refund : null,
      restock: e.args.restock != null ? e.args.restock : null,
    })));
  }

  async function paidTx(id) {
    const map = {};
    for (const e of await laybyEvents()) if (e.id === Number(id) && e.name === "Paid") map[Number(e.args.k)] = e.tx;
    return map;
  }

  async function myPlans(addrs) {
    const set = new Set(addrs.filter(Boolean).map((a) => a.toLowerCase()));
    const ids = [...new Set((await laybyEvents())
      .filter((e) => e.name === "PlanStarted" && set.has(String(e.args.buyer).toLowerCase())).map((e) => e.id))];
    return (await Promise.all(ids.map(item))).filter(Boolean).sort((a, b) => b.plan.start - a.plan.start);
  }

  async function feeBps() {
    try { return Number(await layby().feeBps()); } catch (_) { return 100; }
  }

  async function merchant(addr) {
    const me = addr.toLowerCase();
    const mine = (await allItems()).filter((x) => x.listing.merchant.toLowerCase() === me);
    const evs = await laybyEvents();
    const fee = BigInt(await feeBps());
    let earned = 0n, escrow = 0n;
    for (const x of mine) {
      const price = BigInt(x.listing.price);
      if (x.status === 3) earned += price - (price * fee) / 10000n;
      if (x.status === 2) escrow += BigInt(x.plan.paid);
      if (x.status === 4 || x.status === 5) {
        const e = evs.find((v) => v.id === x.id && (v.name === "Foreclosed" || v.name === "Cancelled"));
        if (e) earned += BigInt(e.args.restock);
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
    const out = { address, deployed, balance: 0n, gas: 0n, sessions: [] };
    if (!deployed) return out;
    [out.balance, out.gas] = await Promise.all([token().balanceOf(address), C().read().getBalance(address)]);
    const I = new ethers.Interface(ABI().account);
    const keys = new Set();
    for (const log of await logsOf(address)) {
      try { const ev = I.parseLog(log); if (ev && ev.name === "SessionAdded") keys.add(ev.args.key); } catch (_) { /* other event */ }
    }
    const acct = rd(address, ABI().account);
    const t = await now();
    for (const key of keys) {
      const s = await acct.sessions(key);
      const session = { target: s.target, selector: s.selector, planId: Number(s.planId), validAfter: Number(s.validAfter), validUntil: Number(s.validUntil), usesLeft: Number(s.usesLeft) };
      // validUntil 0 means the key has no end date.
      out.sessions.push({ key, session, active: session.usesLeft > 0 && (session.validUntil === 0 || session.validUntil > t) });
    }
    return out;
  }

  // ---------- actions: each takes the log L from LaybyUI.act ----------

  async function checkoutWallet(L, id, onProgress) {
    const signer = await C().signer();
    const tk = await wr(cfg().token, ABI().token);
    const lb = await wr(cfg().layby, ABI().layby);
    const budget = S().maxSigning((await layby().listing(id)).interval);
    for (let attempt = 1; ; attempt++) {
      const start = Math.floor(Date.now() / 1000); // the schedule starts as the first prompt opens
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
        if (Math.floor(Date.now() / 1000) - start > budget) { late = true; break; }
      }
      // Re-check right before submitting.
      if (Math.floor(Date.now() / 1000) - start > budget) late = true;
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
    const lastBefore = S().windowOf(l, l.count, start)[1];
    const LI = new ethers.Interface(ABI().layby);
    const TI = new ethers.Interface(ABI().token);
    const AI = new ethers.Interface(ABI().account);
    const targets = [cfg().token, cfg().layby];
    const datas = [TI.encodeFunctionData("approve", [cfg().layby, l.price]), LI.encodeFunctionData("checkout", [id, start])];
    if (cfg().collector) {
      targets.push(addr);
      datas.push(AI.encodeFunctionData("addSession", [cfg().collector, {
        target: cfg().layby, selector: LI.getFunction("payNext").selector, planId: id,
        validAfter: start + l.interval, validUntil: lastBefore, usesLeft: l.count,
      }]));
    } else {
      L.note("No collector key is configured, so you'll pay each instalment yourself from this page.");
    }
    const acct = new ethers.Contract(addr, ABI().account, signer);
    await L.tx("Approving the plan total, starting the plan and giving the collector a key that can only pay this plan, in one transaction.",
      () => acct.executeBatch(targets, datas));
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
    const LI = new ethers.Interface(ABI().layby);
    const TI = new ethers.Interface(ABI().token);
    const text = `Paying instalment ${Number(due.k)}: ${window.LaybyUI.tok(amount)}.`;
    if (who.account) {
      return L.tx(text, () => who.account.executeBatch([cfg().token, cfg().layby],
        [TI.encodeFunctionData("approve", [cfg().layby, amount]), LI.encodeFunctionData("payNext", [it.id])]));
    }
    const me = await who.signer.getAddress();
    const tk = new ethers.Contract(cfg().token, ABI().token, who.signer);
    if ((await tk.allowance(me, cfg().layby)) < amount) {
      await L.tx(`Allowing exactly ${window.LaybyUI.tok(amount)} for this one payment.`, () => tk.approve(cfg().layby, amount));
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

  async function revokeSession(L, address, key) {
    const acct = await wr(address, ABI().account);
    return L.tx("Revoking the key.", () => acct.revokeSession(key));
  }

  window.LaybyLive = {
    mode: "live", now, listings, item, events, paidTx, myPlans, merchant, balance, account, accountAddress, feeBps,
    checkoutWallet, checkoutAccount, payNow, cancel, stopFuture, foreclose, collect, delist, mintAndList,
    createAccount, fundAccount, fundGas, revokeSession,
  };
})();

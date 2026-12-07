// Layby collector: watches plans and, when an instalment is due, collects it (Auth mode) or pays
// it through the buyer's LaybyAccount with a session-key UserOp (Pull mode); after grace it
// forecloses. Its key only pays gas. One JSON line per action on stdout:
//   {t, id, k, action, status: sent|mined|failed|replaced|dropped, tx?, error?, skipped?}
//
// Each tick: check receipts of pending txs (replace any stuck > 90s at the same nonce, +25% gas
// price), scan for new plans, then for each plan re-read the time, decide, and send without
// waiting. A plan with a pending tx is skipped until that tx resolves.
//
// Time is CHAIN time (clock.js): local clock minus the skew to the latest block, measured at
// startup and every minute. The local clock itself is never trusted.
//
//   npm run collector      (config from .env: COLLECTOR_KEY, RPC, NETWORK, TICK_MS)
const { ethers } = require("ethers");
const { LAYBY_ABI, ACCOUNT_ABI, ENTRY_POINT_ABI } = require("./abi.js");
const { decide, sessionLive, Mode } = require("./decide.js");
const { createChainClock } = require("./clock.js");
const { loadPlans, loadState, updateState, knownPlans, markDone, doneIds, STATE_PATH } = require("./scan.js");
const { withRetry, isRevert } = require("./retry.js");
const { pendingAction, bumpGasPrice, newEntry, replacedEntry, NonceTracker, REPLACE_AFTER_MS } = require("./pending.js");
const act = require("./act.js");

const PAY_NEXT_SELECTOR = new ethers.Interface(LAYBY_ABI).getFunction("payNext").selector;
const reason = (e) => String(e?.revert?.name || e?.reason || e?.shortMessage || e?.message || e).split("\n")[0];

function logLine(fields, out = console.log) {
  out(JSON.stringify({ t: new Date().toISOString(), ...fields }));
}

/** Does `buyer` hold a live session for (key, id) that may call payNext(id) on layby? EOAs → false. */
async function isSessionAccount(provider, buyer, key, laybyAddr, id, now) {
  try {
    const code = await provider.getCode(buyer);
    if (!code || code === "0x") return false;
    const acct = new ethers.Contract(buyer, ACCOUNT_ABI, provider);
    const s = await acct.sessions(key, id);
    return sessionLive(s, { layby: laybyAddr, selector: PAY_NEXT_SELECTOR, id, now });
  } catch {
    return false;
  }
}

function makeContext({
  wallet, laybyAddr, entryPointAddr, deployBlock = 0, statePath = STATE_PATH, verificationGas,
  log = logLine, now, nowMs = () => Date.now(), replaceAfterMs = REPLACE_AFTER_MS, clock,
}) {
  const chainClock = clock || createChainClock(wallet.provider, {
    onSync: ({ skew, block, warn }) => log({ action: "clock", skew, block, ...(warn ? { warn: "local clock is more than 30 s off chain time; using chain time" } : {}) }),
  });
  return {
    wallet,
    provider: wallet.provider,
    layby: new ethers.Contract(laybyAddr, LAYBY_ABI, wallet),
    entryPoint: new ethers.Contract(entryPointAddr, ENTRY_POINT_ABI, wallet),
    deployBlock,
    statePath,
    verificationGas,
    log,
    clock: chainClock,
    // chain time in seconds; `now` may be injected by tests
    now: now || (async () => chainClock.now()),
    nowMs,
    replaceAfterMs,
    nonces: new NonceTracker(),
    pending: null, // {planId: entry}, loaded from the state file on the first tick
  };
}

function loadPending(ctx) {
  if (!ctx.pending) ctx.pending = loadState(ctx.statePath, ctx.layby.target).pending || {};
  return ctx.pending;
}

function savePending(ctx) {
  if (!ctx.pending) return;
  updateState(ctx.statePath, ctx.layby.target, (s) => { s.pending = ctx.pending; });
}

async function firstReceipt(provider, hashes) {
  for (const h of hashes) {
    const r = await withRetry(() => provider.getTransactionReceipt(h));
    if (r) return r;
  }
  return null;
}

/** Resolve pending txs: log mined/failed, replace stuck ones, drop ones whose nonce was used elsewhere. */
async function checkPending(ctx) {
  const pending = loadPending(ctx);
  const ids = Object.keys(pending);
  if (!ids.length) return;
  const { provider, wallet } = ctx;
  const confirmed = Number(await withRetry(() => provider.getTransactionCount(wallet.address, "latest")));
  for (const id of ids) {
    const e = pending[id];
    try {
      const receipt = await firstReceipt(provider, e.hashes);
      const what = pendingAction(e, receipt, ctx.nowMs(), confirmed, { replaceAfterMs: ctx.replaceAfterMs });
      const base = { id, k: e.k, action: e.kind };
      if (what === "mined") {
        const out = e.kind === "userop" ? act.userOpOutcome(receipt, e.userOpHash) : { ok: true };
        ctx.log(out.ok ? { ...base, status: "mined", tx: receipt.hash } : { ...base, status: "failed", tx: receipt.hash, error: out.error });
        delete pending[id];
      } else if (what === "reverted") {
        ctx.log({ ...base, status: "failed", tx: receipt.hash, error: "transaction reverted", skipped: true });
        delete pending[id];
      } else if (what === "dropped") {
        ctx.log({ ...base, status: "dropped", tx: e.hash, error: "nonce used by another transaction" });
        delete pending[id];
      } else if (what === "replace") {
        const gasPrice = bumpGasPrice(e.gasPrice, await act.networkGasPrice(provider));
        const hash = await act.sendRequest(wallet, e.req, e.nonce, gasPrice);
        pending[id] = replacedEntry(e, { hash, gasPrice, nowMs: ctx.nowMs() });
        ctx.log({ ...base, status: "replaced", tx: hash, replaces: e.hash, gasPrice: String(gasPrice) });
      }
    } catch (err) {
      ctx.log({ id, k: e.k, action: e.kind, status: "check", error: reason(err) });
    }
  }
  savePending(ctx);
}

/** Decide and act for one plan, without waiting for the tx. Returns what it did. */
async function processPlan(ctx, id, plan) {
  const { layby, provider, wallet } = ctx;
  const pending = loadPending(ctx);
  if (pending[String(id)]) return { type: "pending", tx: pending[String(id)].hash };

  const nd = await withRetry(() => layby.nextDue(id));
  if (nd.validBefore === 0n) return { type: "done" };

  // Fresh time for every plan: earlier plans in this tick may have taken a while.
  const now = Number(await withRetry(() => ctx.now(provider)));
  const pull = Number(plan.mode) === Mode.Pull;
  const session = pull && (await isSessionAccount(provider, plan.buyer, wallet.address, layby.target, id, now));
  const d = decide(plan, nd, now, session);
  if (d.type === "wait") return d;

  const k = Number(nd.k);
  try {
    let req, userOpHash;
    if (d.type === "collect" || d.type === "foreclose") req = await act.prepareLayby(layby, d.type, id);
    else ({ req, userOpHash } = await act.prepareUserop({ entryPoint: ctx.entryPoint, layby, account: plan.buyer, id, wallet, verificationGas: ctx.verificationGas }));

    const gasPrice = await act.networkGasPrice(provider);
    const nonce = await ctx.nonces.take(provider, wallet.address, pending);
    let hash;
    try {
      hash = await act.sendRequest(wallet, req, nonce, gasPrice);
    } catch (e) {
      ctx.nonces.reset(); // the local count may now be wrong
      throw e;
    }
    pending[String(id)] = newEntry({ kind: d.type, k, nonce, hash, gasPrice, req, userOpHash, nowMs: ctx.nowMs() });
    savePending(ctx);
    ctx.log({ id: String(id), k, action: d.type, status: "sent", tx: hash });
    return { ...d, tx: hash };
  } catch (e) {
    // A revert is a skip: the plan is tried again next tick until validBefore.
    const code = e?.code === "FEE_CAP_TOO_LOW" ? "fee_cap_too_low" : undefined;
    ctx.log({ id: String(id), k, action: d.type, error: code || reason(e), skipped: isRevert(e) || Boolean(code) || undefined });
    return { ...d, error: code || reason(e) };
  }
}

/** One pass. `opts.plans` (Map id → plan) skips the log scan, e.g. for a script watching one plan. */
async function tick(ctx, opts = {}) {
  loadPending(ctx);
  try {
    await checkPending(ctx);
  } catch (e) {
    ctx.log({ action: "pending", error: reason(e) });
  }

  let plans = opts.plans;
  if (!plans) {
    try {
      plans = await loadPlans(ctx.provider, ctx.layby, ctx.deployBlock, { statePath: ctx.statePath });
    } catch (e) {
      // keep acting on the plans we already know about
      ctx.log({ action: "scan", error: reason(e) });
      plans = knownPlans(ctx.statePath, ctx.layby.target);
    }
  }
  const done = doneIds(ctx.statePath, ctx.layby.target);
  const results = [];
  for (const [id, plan] of plans) {
    if (done.has(String(id))) continue;
    try {
      const r = await processPlan(ctx, BigInt(id), plan);
      if (r.type === "done") {
        markDone(ctx.statePath, ctx.layby.target, id);
        ctx.log({ id: String(id), action: "settled" });
      }
      results.push({ id: String(id), ...r });
    } catch (e) {
      ctx.log({ id: String(id), action: "read", error: reason(e) });
    }
  }
  return results;
}

async function main() {
  const { loadConfig } = require("./config.js");
  const cfg = loadConfig();
  const provider = new ethers.JsonRpcProvider(cfg.rpc, cfg.chainId || undefined, { staticNetwork: true });
  const wallet = new ethers.Wallet(cfg.key, provider);
  const ctx = makeContext({
    wallet,
    laybyAddr: cfg.layby,
    entryPointAddr: cfg.entryPoint,
    deployBlock: cfg.deployBlock,
    verificationGas: cfg.verificationGas,
  });

  process.on("unhandledRejection", (e) => logLine({ action: "unhandled", error: reason(e) }));
  const stop = (signal) => {
    try {
      savePending(ctx);
    } finally {
      logLine({ action: "stop", signal });
      process.exit(0);
    }
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));

  // Measure the clock skew before anything else, and log it: a wrong local clock is the first
  // thing to rule out when the collector misbehaves.
  const skew = await withRetry(() => ctx.clock.sync());
  logLine({ action: "start", network: cfg.network, layby: cfg.layby, collector: wallet.address, tickMs: cfg.tickMs, skew: Math.round(skew * 10) / 10 });
  const stopAt = cfg.runForMs > 0 ? Date.now() + cfg.runForMs : Infinity;
  for (;;) {
    if (Date.now() >= stopAt) {
      savePending(ctx);
      logLine({ action: "stop", reason: "run-for elapsed" });
      return;
    }
    try {
      await tick(ctx);
    } catch (e) {
      logLine({ action: "tick", error: reason(e) });
    }
    await new Promise((r) => setTimeout(r, cfg.tickMs));
  }
}

module.exports = { tick, processPlan, checkPending, makeContext, isSessionAccount, logLine, PAY_NEXT_SELECTOR };

if (require.main === module) {
  main().catch((e) => {
    logLine({ action: "fatal", error: reason(e) });
    process.exitCode = 1;
  });
}

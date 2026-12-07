// Layby collector: watches plans and, when an instalment is due, collects it (Auth mode) or pays
// it through the buyer's LaybyAccount with a session-key UserOp (Pull mode); after grace it
// forecloses. Its key only pays gas. One JSON line per action on stdout: {t, id, action, tx?, error?}.
//
//   npm run collector      (config from .env: COLLECTOR_KEY, RPC, NETWORK, TICK_MS)
const { ethers } = require("ethers");
const { LAYBY_ABI, ACCOUNT_ABI, ENTRY_POINT_ABI } = require("./abi.js");
const { decide, sessionLive, Mode } = require("./decide.js");
const { loadPlans, markDone, doneIds, STATE_PATH } = require("./scan.js");
const { withRetry, isRevert } = require("./retry.js");
const act = require("./act.js");

const PAY_NEXT_SELECTOR = new ethers.Interface(LAYBY_ABI).getFunction("payNext").selector;
const wallSeconds = () => Math.floor(Date.now() / 1000);
const reason = (e) => String(e?.revert?.name || e?.reason || e?.shortMessage || e?.message || e).split("\n")[0];

function logLine(fields, out = console.log) {
  out(JSON.stringify({ t: new Date().toISOString(), ...fields }));
}

/** Does `buyer` hold a live session for `key` that may call payNext(id) on layby? EOAs → false. */
async function isSessionAccount(provider, buyer, key, laybyAddr, id, now) {
  try {
    const code = await provider.getCode(buyer);
    if (!code || code === "0x") return false;
    const acct = new ethers.Contract(buyer, ACCOUNT_ABI, provider);
    const s = await acct.sessions(key);
    return sessionLive(s, { layby: laybyAddr, selector: PAY_NEXT_SELECTOR, id, now });
  } catch {
    return false;
  }
}

function makeContext({ wallet, laybyAddr, entryPointAddr, deployBlock = 0, statePath = STATE_PATH, verificationGas, log = logLine, now }) {
  return {
    wallet,
    provider: wallet.provider,
    layby: new ethers.Contract(laybyAddr, LAYBY_ABI, wallet),
    entryPoint: new ethers.Contract(entryPointAddr, ENTRY_POINT_ABI, wallet),
    deployBlock,
    statePath,
    verificationGas,
    log,
    now: now || (async (provider) => ({ block: (await provider.getBlock("latest")).timestamp, wall: wallSeconds() })),
  };
}

/** Decide and act for one plan. Returns the action taken (or 'wait' / 'done'). */
async function processPlan(ctx, id, plan, times) {
  const { layby, provider, wallet } = ctx;
  const nd = await withRetry(() => layby.nextDue(id));
  if (nd.validBefore === 0n) return { type: "done" };

  const pull = Number(plan.mode) === Mode.Pull;
  const session = pull && (await isSessionAccount(provider, plan.buyer, wallet.address, layby.target, id, times.block > times.wall ? times.block : times.wall));
  const d = decide(plan, nd, times, session);
  if (d.type === "wait") return d;

  const k = Number(nd.k);
  try {
    let res;
    if (d.type === "collect") res = await act.collect(layby, id, { idle: times.block <= Number(nd.validAfter) });
    else if (d.type === "foreclose") res = await act.foreclose(layby, id, { idle: times.block < Number(nd.validBefore) });
    else res = await act.userop({ entryPoint: ctx.entryPoint, layby, account: plan.buyer, id, wallet, verificationGas: ctx.verificationGas });
    ctx.log({ id: String(id), k, action: d.type, tx: res.tx });
    return { ...d, ...res };
  } catch (e) {
    // A revert is a skip: the plan is tried again next tick until validBefore.
    ctx.log({ id: String(id), k, action: d.type, error: reason(e), skipped: isRevert(e) || undefined, tx: e.hash });
    return { ...d, error: reason(e) };
  }
}

async function tick(ctx) {
  const plans = await loadPlans(ctx.provider, ctx.layby, ctx.deployBlock, { statePath: ctx.statePath });
  const done = doneIds(ctx.statePath, ctx.layby.target);
  const times = await withRetry(() => ctx.now(ctx.provider));
  const results = [];
  for (const [id, plan] of plans) {
    if (done.has(id)) continue;
    try {
      const r = await processPlan(ctx, BigInt(id), plan, times);
      if (r.type === "done") {
        markDone(ctx.statePath, ctx.layby.target, id);
        ctx.log({ id, action: "settled" });
      }
      results.push({ id, ...r });
    } catch (e) {
      ctx.log({ id, action: "read", error: reason(e) });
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
  logLine({ action: "start", network: cfg.network, layby: cfg.layby, collector: wallet.address, tickMs: cfg.tickMs });
  let stopping = false;
  process.on("SIGINT", () => { stopping = true; });
  while (!stopping) {
    try {
      await tick(ctx);
    } catch (e) {
      logLine({ action: "tick", error: reason(e) });
    }
    await new Promise((r) => setTimeout(r, cfg.tickMs));
  }
}

module.exports = { tick, processPlan, makeContext, isSessionAccount, logLine, PAY_NEXT_SELECTOR };

if (require.main === module) {
  main().catch((e) => {
    logLine({ action: "fatal", error: reason(e) });
    process.exitCode = 1;
  });
}

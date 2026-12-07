// Finds plans by reading PlanStarted logs in small chunks (the Aevum RPC limits log ranges).
// Progress is cached in collector/.state.json so restarts do not rescan from deployBlock.
const fs = require("fs");
const path = require("path");
const { withRetry } = require("./retry.js");

const CHUNK = 90;
const STATE_PATH = path.join(__dirname, "..", ".state.json");

function loadState(statePath, laybyAddr) {
  try {
    const s = JSON.parse(fs.readFileSync(statePath, "utf8"));
    if (String(s.layby).toLowerCase() === String(laybyAddr).toLowerCase()) {
      return { layby: laybyAddr, cursor: s.cursor ?? null, plans: s.plans || {}, done: s.done || [] };
    }
  } catch {
    // missing or unreadable: start fresh
  }
  return { layby: laybyAddr, cursor: null, plans: {}, done: [] };
}

function saveState(statePath, state) {
  const tmp = statePath + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n");
  fs.renameSync(tmp, statePath);
}

/**
 * @returns {Promise<Map<string, {buyer: string, mode: number, start: number}>>} keyed by plan id (decimal string)
 */
async function loadPlans(provider, layby, fromBlock, { statePath = STATE_PATH, chunk = CHUNK, retry = {} } = {}) {
  const addr = layby.target ?? (await layby.getAddress());
  const p = provider ?? layby.runner?.provider ?? layby.runner;
  const state = loadState(statePath, addr);
  const latest = Number(await withRetry(() => p.getBlockNumber(), retry));
  let from = state.cursor == null ? Number(fromBlock) : Math.max(Number(fromBlock), state.cursor + 1);

  while (from <= latest) {
    const to = Math.min(from + chunk - 1, latest);
    const logs = await withRetry(() => layby.queryFilter(layby.filters.PlanStarted(), from, to), retry);
    for (const l of logs) {
      state.plans[l.args.id.toString()] = { buyer: l.args.buyer, mode: Number(l.args.mode), start: Number(l.args.start) };
    }
    state.cursor = to;
    saveState(statePath, state);
    from = to + 1;
  }
  if (state.cursor == null) saveState(statePath, state);
  return new Map(Object.entries(state.plans));
}

/** Remember plans that have settled so later ticks skip them. */
function markDone(statePath, laybyAddr, id) {
  const state = loadState(statePath, laybyAddr);
  if (!state.done.includes(String(id))) state.done.push(String(id));
  saveState(statePath, state);
}

function doneIds(statePath, laybyAddr) {
  return new Set(loadState(statePath, laybyAddr).done);
}

module.exports = { loadPlans, loadState, saveState, markDone, doneIds, CHUNK, STATE_PATH };

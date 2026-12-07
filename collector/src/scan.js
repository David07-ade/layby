// Finds plans by reading PlanStarted logs in small chunks (the Aevum RPC limits log ranges).
// Progress is cached in collector/.state.json so restarts do not rescan from deployBlock.
// The same file holds settled plan ids and the collector's pending transactions.
const fs = require("fs");
const path = require("path");
const { withRetry } = require("./retry.js");

const CHUNK = 1000; // the Aevum RPC refuses eth_getLogs ranges over 1000 blocks
const REORG_MARGIN = 5; // re-read the last few blocks each scan; plans are keyed by id, so re-reads are harmless
const STATE_PATH = path.join(__dirname, "..", ".state.json");

function emptyState(laybyAddr) {
  return { layby: laybyAddr, cursor: null, plans: {}, done: [], pending: {} };
}

function loadState(statePath, laybyAddr) {
  try {
    const s = JSON.parse(fs.readFileSync(statePath, "utf8"));
    if (String(s.layby).toLowerCase() === String(laybyAddr).toLowerCase()) {
      return { layby: laybyAddr, cursor: s.cursor ?? null, plans: s.plans || {}, done: s.done || [], pending: s.pending || {} };
    }
  } catch {
    // missing or unreadable: start fresh
  }
  return emptyState(laybyAddr);
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Atomic write: tmp file + fsync + rename. On Windows a scanner can briefly lock the target; retry. */
function saveState(statePath, state, { tries = 4 } = {}) {
  const tmp = statePath + ".tmp";
  const fd = fs.openSync(tmp, "w");
  try {
    fs.writeSync(fd, JSON.stringify(state, null, 2) + "\n");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  for (let i = 1; ; i++) {
    try {
      fs.renameSync(tmp, statePath);
      return;
    } catch (e) {
      if (i >= tries || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) throw e;
      sleepSync(50 * i);
    }
  }
}

/** Read-modify-write the state file. */
function updateState(statePath, laybyAddr, fn) {
  const state = loadState(statePath, laybyAddr);
  fn(state);
  saveState(statePath, state);
  return state;
}

/**
 * @returns {Promise<Map<string, {buyer: string, mode: number, start: number}>>} keyed by plan id (decimal string)
 */
async function loadPlans(provider, layby, fromBlock, { statePath = STATE_PATH, chunk = CHUNK, retry = {} } = {}) {
  const addr = layby.target ?? (await layby.getAddress());
  const p = provider ?? layby.runner?.provider ?? layby.runner;
  const latest = Number(await withRetry(() => p.getBlockNumber(), retry));
  const start = loadState(statePath, addr);
  let from = start.cursor == null ? Number(fromBlock) : Math.max(Number(fromBlock), start.cursor + 1 - REORG_MARGIN);

  while (from <= latest) {
    const to = Math.min(from + chunk - 1, latest);
    const logs = await withRetry(() => layby.queryFilter(layby.filters.PlanStarted(), from, to), retry);
    // re-read the file each chunk so pending/done written meanwhile are kept
    updateState(statePath, addr, (s) => {
      for (const l of logs) {
        s.plans[l.args.id.toString()] = { buyer: l.args.buyer, mode: Number(l.args.mode), start: Number(l.args.start) };
      }
      s.cursor = Math.max(s.cursor ?? -1, to);
    });
    from = to + 1;
  }
  const state = loadState(statePath, addr);
  if (state.cursor == null) saveState(statePath, state);
  return new Map(Object.entries(state.plans));
}

/** Plans already known from earlier scans (used when a scan fails). */
function knownPlans(statePath, laybyAddr) {
  return new Map(Object.entries(loadState(statePath, laybyAddr).plans));
}

/** Remember plans that have settled so later ticks skip them. */
function markDone(statePath, laybyAddr, id) {
  updateState(statePath, laybyAddr, (s) => {
    if (!s.done.includes(String(id))) s.done.push(String(id));
  });
}

function doneIds(statePath, laybyAddr) {
  return new Set(loadState(statePath, laybyAddr).done);
}

module.exports = {
  loadPlans, loadState, saveState, updateState, knownPlans, markDone, doneIds, CHUNK, REORG_MARGIN, STATE_PATH,
};

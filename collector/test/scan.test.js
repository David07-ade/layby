const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { loadPlans } = require("../src/scan.js");

function fakeLayby(events, latest) {
  const ranges = [];
  return {
    ranges,
    target: "0x2222222222222222222222222222222222222222",
    filters: { PlanStarted: () => "PlanStarted" },
    runner: { provider: { getBlockNumber: async () => latest } },
    queryFilter: async (f, from, to) => {
      assert.equal(f, "PlanStarted");
      ranges.push([from, to]);
      return events
        .filter((e) => e.blockNumber >= from && e.blockNumber <= to)
        .map((e) => ({ blockNumber: e.blockNumber, args: { id: e.id, buyer: e.buyer, mode: e.mode, start: e.start } }));
    },
  };
}

test("loadPlans reads PlanStarted in chunks (90 here) and resumes from the cursor minus a 5-block reorg margin", async () => {
  const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "layby-")), "state.json");
  const events = [
    { blockNumber: 15, id: 1n, buyer: "0xa", mode: 0n, start: 100n },
    { blockNumber: 150, id: 2n, buyer: "0xb", mode: 1n, start: 200n },
  ];
  let layby = fakeLayby(events, 200);
  let plans = await loadPlans(null, layby, 10, { statePath, chunk: 90 });
  assert.deepEqual(layby.ranges, [[10, 99], [100, 189], [190, 200]]);
  assert.deepEqual([...plans.keys()], ["1", "2"]);
  assert.deepEqual(plans.get("2"), { buyer: "0xb", mode: 1, start: 200 });

  events.push({ blockNumber: 230, id: 3n, buyer: "0xc", mode: 0n, start: 300n });
  layby = fakeLayby(events, 240);
  plans = await loadPlans(null, layby, 10, { statePath, chunk: 90 });
  assert.deepEqual(layby.ranges, [[196, 240]]);
  assert.equal(plans.size, 3);
});

test("a log re-read inside the reorg margin is picked up, and pending/done entries survive scans", async () => {
  const { saveState, loadState } = require("../src/scan.js");
  const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "layby-")), "state.json");
  const addr = "0x2222222222222222222222222222222222222222";
  saveState(statePath, { layby: addr, cursor: 100, plans: {}, done: ["9"], pending: { 4: { nonce: 1 } } });
  // reorg: a PlanStarted that was not there before now sits at block 98 (≤ cursor)
  const layby = fakeLayby([{ blockNumber: 98, id: 5n, buyer: "0xe", mode: 0n, start: 1n }], 100);
  const plans = await loadPlans(null, layby, 0, { statePath });
  assert.deepEqual(layby.ranges, [[96, 100]]);
  assert.ok(plans.has("5"));
  const s = loadState(statePath, addr);
  assert.deepEqual(s.done, ["9"]);
  assert.deepEqual(s.pending, { 4: { nonce: 1 } });
  assert.equal(s.cursor, 100);
});

test("loadPlans starts over when the state is for another Layby", async () => {
  const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "layby-")), "state.json");
  fs.writeFileSync(statePath, JSON.stringify({ layby: "0xother", cursor: 500, plans: { 9: {} } }));
  const layby = fakeLayby([], 50);
  const plans = await loadPlans(null, layby, 0, { statePath });
  assert.equal(plans.size, 0);
  assert.deepEqual(layby.ranges, [[0, 50]]);
});

test("default chunk is 1000 blocks: the Aevum RPC's eth_getLogs limit is never exceeded", async () => {
  const { CHUNK } = require("../src/scan.js");
  assert.equal(CHUNK, 1000);
  const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "layby-")), "state.json");
  const layby = fakeLayby([{ blockNumber: 2500, id: 1n, buyer: "0xa", mode: 0n, start: 1n }], 3100);
  const plans = await loadPlans(null, layby, 0, { statePath });
  assert.deepEqual(layby.ranges, [[0, 999], [1000, 1999], [2000, 2999], [3000, 3100]]);
  for (const [a, b] of layby.ranges) assert.ok(b - a + 1 <= 1000);
  assert.ok(plans.has("1"));
});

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

test("loadPlans reads PlanStarted in 90-block chunks and resumes from the saved cursor", async () => {
  const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "layby-")), "state.json");
  const events = [
    { blockNumber: 15, id: 1n, buyer: "0xa", mode: 0n, start: 100n },
    { blockNumber: 150, id: 2n, buyer: "0xb", mode: 1n, start: 200n },
  ];
  let layby = fakeLayby(events, 200);
  let plans = await loadPlans(null, layby, 10, { statePath });
  assert.deepEqual(layby.ranges, [[10, 99], [100, 189], [190, 200]]);
  assert.deepEqual([...plans.keys()], ["1", "2"]);
  assert.deepEqual(plans.get("2"), { buyer: "0xb", mode: 1, start: 200 });

  events.push({ blockNumber: 230, id: 3n, buyer: "0xc", mode: 0n, start: 300n });
  layby = fakeLayby(events, 240);
  plans = await loadPlans(null, layby, 10, { statePath });
  assert.deepEqual(layby.ranges, [[201, 240]]);
  assert.equal(plans.size, 3);
});

test("loadPlans starts over when the state is for another Layby", async () => {
  const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "layby-")), "state.json");
  fs.writeFileSync(statePath, JSON.stringify({ layby: "0xother", cursor: 500, plans: { 9: {} } }));
  const layby = fakeLayby([], 50);
  const plans = await loadPlans(null, layby, 0, { statePath });
  assert.equal(plans.size, 0);
  assert.deepEqual(layby.ranges, [[0, 50]]);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const { withRetry } = require("../src/retry.js");

const noSleep = () => Promise.resolve();
const rpcError = () => Object.assign(new Error("timeout"), { code: "TIMEOUT" });

test("retries RPC errors then succeeds", async () => {
  let calls = 0;
  const waits = [];
  const out = await withRetry(
    async () => {
      calls++;
      if (calls < 3) throw rpcError();
      return "ok";
    },
    { baseMs: 100, rand: () => 0.5, sleep: (ms) => (waits.push(ms), noSleep()) },
  );
  assert.equal(out, "ok");
  assert.equal(calls, 3);
  assert.equal(waits.length, 2);
  assert.ok(waits[1] > waits[0], "backoff grows");
});

test("does not retry CALL_EXCEPTION", async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(
      async () => {
        calls++;
        throw Object.assign(new Error("execution reverted"), { code: "CALL_EXCEPTION" });
      },
      { sleep: noSleep },
    ),
    { code: "CALL_EXCEPTION" },
  );
  assert.equal(calls, 1);
});

test("does not retry a revert reported only in the message", async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(async () => { calls++; throw new Error("VM Exception: reverted with custom error NotDue()"); }, { sleep: noSleep }),
  );
  assert.equal(calls, 1);
});

test("gives up after tries", async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(
      async () => {
        calls++;
        throw rpcError();
      },
      { tries: 3, sleep: noSleep },
    ),
    { code: "TIMEOUT" },
  );
  assert.equal(calls, 3);
});

test("jitter comes from the injected rand", async () => {
  async function firstWait(r) {
    const waits = [];
    let n = 0;
    await withRetry(async () => { if (n++ === 0) throw rpcError(); return 1; },
      { baseMs: 1000, rand: () => r, sleep: (ms) => (waits.push(ms), noSleep()) });
    return waits[0];
  }
  assert.equal(await firstWait(0), 500);
  assert.equal(await firstWait(0.999), 1499);
});

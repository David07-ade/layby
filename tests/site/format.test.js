const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../../site/lib/format.js");

test("units shows 2 decimals, more only when needed", () => {
  assert.equal(F.units(12_500_000n), "12.50");
  assert.equal(F.units(1_000_001n), "1.000001");
  assert.equal(F.units(1_234_000_000n), "1,234.00");
  assert.equal(F.units(0n), "0.00");
});

test("parseUnits round-trips and rejects junk", () => {
  assert.equal(F.parseUnits("12.5"), 12_500_000n);
  assert.equal(F.parseUnits("40"), 40_000_000n);
  assert.throws(() => F.parseUnits("abc"), /Enter an amount/);
  assert.throws(() => F.parseUnits("1.0000001"), /decimal places/);
});

test("duration and plan summary read plainly", () => {
  assert.equal(F.duration(60), "1 min");
  assert.equal(F.duration(120), "2 min");
  assert.equal(F.duration(604800), "1 week");
  assert.equal(F.duration(172800), "2 days");
  assert.equal(F.planSummary({ downBps: 2500, count: 3, interval: 604800 }), "25% now, then 3 payments, one every 1 week");
  assert.equal(F.planSummary({ downBps: 0, count: 1, interval: 60 }), "Nothing now, then 1 payment, one every 1 min");
});

test("relative time", () => {
  assert.equal(F.relative(1180, 1000), "in 3 min");
  assert.equal(F.relative(1000, 8200), "2 hours ago");
});

test("status labels", () => {
  assert.equal(F.statusName(2), "Active");
  assert.equal(F.statusLabel(3), "Paid off");
  assert.equal(F.statusLabel(99), "Not listed");
});

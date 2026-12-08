// Live write-path tests: the real app, the real chain, an injected wallet (see wallet.mjs).
// Each scenario lists its own item through Sell, so a failure in one doesn't strand the others.
import { test, expect } from "@playwright/test";
import { ethers } from "ethers";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEP, wallets, token, layby, pass, provider, accountOf, ACCOUNT_ABI, STATUS, chainNow, until, untilChain, topUpBuyer, record, sent, snapshot } from "./chain.mjs";
import { rolePage, shot, listViaSell, collectorMark, collectorSince, recordPlanTxs } from "./helpers.mjs";

const U = (s) => ethers.parseUnits(s, 6);
// Presentable names: these items show in the live shop while a scenario runs.
const NAMES = {
  A: { name: "Lagos Tech Fest day pass", kind: "Event pass" },
  B: { name: "Accra product design workshop seat", kind: "Course seat" },
  C: { name: "Nairobi DevFest weekend pass", kind: "Event pass" },
  D: { name: "Layby demo pass", kind: "Event pass" },
  E: { name: "Pixel art toolkit licence", kind: "Software licence" },
};
const TERMS = { price: "0.20", down: 25, count: 3, interval: 120, grace: 120, restock: 10 };
const STATE = path.join(path.dirname(fileURLToPath(import.meta.url)), ".results/state.json");
const readState = () => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {});
const writeState = (o) => {
  mkdirSync(path.dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify({ ...readState(), ...o }, null, 1));
};
const note = (t) => test.info().annotations.push({ type: "evidence", description: t });
const finding = (t) => test.info().annotations.push({ type: "finding", description: t });
const pageErrors = (errs) => errs.filter((e) => !/favicon/i.test(e));

/**
 * Waits for instalment k of plan `id` to be paid (by the running collector). If it isn't paid within
 * 75 s of its window opening, the merchant submits collect() itself (when allowed), recorded as a finding.
 */
async function waitPaid(scenario, id, k, { allowFallback = true } = {}) {
  const l = await layby.listing(id);
  const p0 = await layby.plan(id);
  const va = Number(p0.start) + k * Number(l.interval);
  const vb = va + Number(l.grace);
  await untilChain(va, `instalment ${k} window of plan ${id}`);
  await until(async () => Number((await layby.plan(id)).paidCount) >= k || Number((await layby.plan(id)).status) !== 2 || (await chainNow()) > va + 75, { what: `payment ${k}`, every: 3000, timeout: 300_000 });
  if (Number((await layby.plan(id)).paidCount) >= k) return true;
  finding(`collector did not pay plan ${id} k=${k} within 75 s of its window opening (chain ${va})`);
  if (!allowFallback || (await chainNow()) > vb - 10) return false;
  const c = new ethers.Contract(DEP.layby, ["function collect(uint256)"], wallets.merchant);
  const tx = await c.collect(id);
  await tx.wait();
  record(scenario, `merchant: collect(${id}) k=${k} (harness fallback, collector was late)`, tx.hash);
  return true;
}

test.beforeAll(async () => {
  console.log("balances before:", JSON.stringify(await snapshot()));
});
test.afterAll(async () => {
  // Leave the live shop clean: withdraw any listing of the merchant's that is still for sale.
  const n = Number(await layby.listingCount());
  const merchantLayby = new ethers.Contract(DEP.layby, ["function delist(uint256)"], wallets.merchant);
  for (let i = 1; i <= n; i++) {
    const l = await layby.listing(i);
    if (l.merchant !== wallets.merchant.address || STATUS[Number(await layby.status(i))] !== "Listed") continue;
    const tx = await merchantLayby.delist(i);
    await tx.wait();
    record("cleanup", `merchant: delist(${i}) (harness cleanup)`, tx.hash);
  }
  console.log("balances after:", JSON.stringify(await snapshot()));
});

test("1. merchant Sell: mint and list", async ({ browser }) => {
  const ctx = { scenario: "S1" };
  const m = await rolePage(browser, "merchant", ctx, "/sell");
  const { id, listing } = await listViaSell(m.page, "S1", { ...NAMES.A, ...TERMS });
  expect(listing.merchant).toBe(wallets.merchant.address);
  expect(listing.nft.toLowerCase()).toBe(DEP.demoPass.toLowerCase());
  expect(listing.price).toBe(U(TERMS.price));
  expect(Number(listing.count)).toBe(3);
  expect(Number(listing.interval)).toBe(120);
  expect(Number(listing.grace)).toBe(120);
  expect(Number(listing.downBps)).toBe(2500);
  expect(Number(listing.restockBps)).toBe(1000);
  expect(STATUS[Number(await layby.status(id))]).toBe("Listed");
  expect((await pass.ownerOf(listing.tokenId)).toLowerCase()).toBe(DEP.layby.toLowerCase());
  const mine = sent.filter((s) => s.scenario === "S1").map((s) => s.what);
  expect(mine).toEqual([expect.stringMatching(/^mint/), expect.stringMatching(/^approve/), expect.stringMatching(/^list/)]);
  await m.page.getByRole("link", { name: "Shop" }).first().click();
  await expect(m.page.getByText(NAMES.A.name).first()).toBeVisible({ timeout: 60_000 });
  await shot(m.page, "S1", "shop");
  writeState({ s2Item: id });
  note(`listing ${id}, tokenId ${listing.tokenId}; txs ${sent.filter((s) => s.scenario === "S1").map((s) => s.what + " " + s.hash).join(", ")}`);
  expect(pageErrors(m.errors)).toEqual([]);
  await m.context.close();
});

test("2. buyer wallet checkout, collector collects, paid off", async ({ browser }) => {
  const ctx = { scenario: "S2" };
  let { s2Item: id } = readState();
  if (!id || STATUS[Number(await layby.status(id))] !== "Listed") {
    const m = await rolePage(browser, "merchant", ctx, "/sell");
    id = (await listViaSell(m.page, "S2", { ...NAMES.A, ...TERMS })).id;
    await m.context.close();
  }
  const l = await layby.listing(id);
  await topUpBuyer("S2", "0.20", "0.05");
  const bBefore = await token.balanceOf(wallets.buyer.address);
  const mBefore = await token.balanceOf(wallets.merchant.address);
  const fromBlock = await provider.getBlockNumber();
  const mark = collectorMark();

  const b = await rolePage(browser, "buyer", ctx, "/shop");
  await b.page.locator(`a[href="/item/${id}"]`).first().click();
  await expect(b.page).toHaveURL(new RegExp(`/item/${id}$`));
  await shot(b.page, "S2", "item");
  await b.page.getByRole("button", { name: "Sign 4 payments" }).click();
  await shot(b.page, "S2", "sign-sheet");
  await b.page.getByRole("button", { name: "Start signing" }).click();
  await b.page.getByText("Your plan has started").waitFor({ timeout: 180_000 });
  await shot(b.page, "S2", "success");
  expect(b.wallet.state.signed).toBe(4);
  let p = await layby.plan(id);
  expect(STATUS[Number(p.status)]).toBe("Active");
  expect(p.buyer).toBe(wallets.buyer.address);
  expect(Number(p.mode)).toBe(0);
  expect(p.paid).toBe(U("0.05"));
  expect(bBefore - (await token.balanceOf(wallets.buyer.address))).toBe(U("0.05"));
  note(`plan ${id} started at chain ${p.start}`);

  await b.page.getByRole("link", { name: "Open the plan" }).click();
  await expect(b.page).toHaveURL(new RegExp(`/plan/${id}$`));
  await expect(b.page.getByText("Down payment taken").first()).toBeVisible({ timeout: 60_000 });
  await shot(b.page, "S2", "plan-active");

  for (const k of [1, 2, 3]) {
    await waitPaid("S2", id, k);
    if (k === 1) {
      await b.page.reload();
      await expect(b.page.getByText(/Payment 1 of 3 (collected by|paid by)/).first()).toBeVisible({ timeout: 60_000 });
      await shot(b.page, "S2", "plan-collected-1");
    }
  }
  p = await layby.plan(id);
  expect(STATUS[Number(p.status)]).toBe("PaidOff");
  expect((await pass.ownerOf(l.tokenId)).toLowerCase()).toBe(wallets.buyer.address.toLowerCase());
  expect((await token.balanceOf(wallets.merchant.address)) - mBefore).toBe(U("0.198")); // price minus the 1% fee
  await b.page.reload();
  await expect(b.page.getByRole("heading", { name: "Paid off" })).toBeVisible({ timeout: 60_000 });
  await expect(b.page.getByText(/Payment 3 of 3/).first()).toBeVisible({ timeout: 60_000 });
  await shot(b.page, "S2", "plan-paid-off");
  const logs = await recordPlanTxs("S2", id, fromBlock - 5);
  note(`collector log for plan ${id}: ${JSON.stringify(collectorSince(mark).filter((x) => String(x.id) === String(id)))}`);
  note(`events: ${logs.map((e) => e.name + (e.name === "Paid" ? e.args[1] : "") + "@" + e.tx).join(" ")}`);
  expect(pageErrors(b.errors)).toEqual([]);
  await b.context.close();
});

test("3. buyer Pay now on a second plan, then Cancel (refund minus restock)", async ({ browser }) => {
  const ctx = { scenario: "S3" };
  const m = await rolePage(browser, "merchant", ctx, "/sell");
  const { id, listing: l } = await listViaSell(m.page, "S3", { ...NAMES.B, ...TERMS });
  await m.context.close();
  await topUpBuyer("S3", "0.10", "0.05");
  const fromBlock = await provider.getBlockNumber();

  const b = await rolePage(browser, "buyer", ctx, `/item/${id}`);
  await b.page.getByRole("button", { name: "Sign 4 payments" }).click();
  await b.page.getByRole("button", { name: "Start signing" }).click();
  await b.page.getByText("Your plan has started").waitFor({ timeout: 180_000 });
  await b.page.getByRole("link", { name: "Open the plan" }).click();
  await expect(b.page).toHaveURL(new RegExp(`/plan/${id}$`));

  // Pay now: instalment 1, before its window opens
  await b.page.getByRole("button", { name: "Pay payment 1 now" }).click();
  await shot(b.page, "S3", "pay-now-sheet");
  const before = sent.length;
  await b.page.getByRole("button", { name: /^Pay [\d.]+ tUSD8$/ }).click();
  await b.page.getByRole("button", { name: "Done" }).waitFor({ timeout: 180_000 });
  await shot(b.page, "S3", "pay-now-done");
  note(`pay now txs: ${sent.slice(before).map((s) => s.what + " " + s.hash).join(", ")}`);
  let p = await layby.plan(id);
  expect(Number(p.paidCount)).toBe(1);
  expect(p.paid).toBe(U("0.10"));
  await b.page.getByRole("button", { name: "Done" }).click();

  const bBal = await token.balanceOf(wallets.buyer.address);
  const mBal = await token.balanceOf(wallets.merchant.address);
  await b.page.getByRole("button", { name: "Cancel plan" }).click();
  await expect(b.page.getByText("Back to you")).toBeVisible();
  await shot(b.page, "S3", "cancel-sheet");
  await b.page.getByRole("button", { name: /Cancel and refund 0\.08/ }).click();
  await b.page.getByRole("button", { name: "Done" }).waitFor({ timeout: 180_000 });
  p = await layby.plan(id);
  expect(STATUS[Number(p.status)]).toBe("Cancelled");
  expect((await token.balanceOf(wallets.buyer.address)) - bBal).toBe(U("0.08"));
  expect((await token.balanceOf(wallets.merchant.address)) - mBal).toBe(U("0.02"));
  expect((await pass.ownerOf(l.tokenId)).toLowerCase()).toBe(wallets.merchant.address.toLowerCase());
  await b.page.getByRole("button", { name: "Done" }).click();
  await b.page.reload();
  await expect(b.page.getByRole("heading", { name: "Cancelled" })).toBeVisible({ timeout: 60_000 });
  await shot(b.page, "S3", "cancelled");
  await recordPlanTxs("S3", id, fromBlock - 5);
  expect(pageErrors(b.errors)).toEqual([]);
  await b.context.close();
});

test("4. Stop future payments (cancelAuthorization), then the plan forecloses", async ({ browser }) => {
  const ctx = { scenario: "S4" };
  const m = await rolePage(browser, "merchant", ctx, "/sell");
  const { id } = await listViaSell(m.page, "S4", { ...NAMES.C, ...TERMS });
  await m.context.close();
  await topUpBuyer("S4", "0.05", "0.05");
  const fromBlock = await provider.getBlockNumber();
  const mark = collectorMark();

  const b = await rolePage(browser, "buyer", ctx, `/item/${id}`);
  await b.page.getByRole("button", { name: "Sign 4 payments" }).click();
  await b.page.getByRole("button", { name: "Start signing" }).click();
  await b.page.getByText("Your plan has started").waitFor({ timeout: 180_000 });
  await b.page.getByRole("link", { name: "Open the plan" }).click();

  await b.page.getByRole("button", { name: "Stop future payments" }).click();
  await shot(b.page, "S4", "stop-sheet");
  const signedBefore = b.wallet.state.signed;
  await b.page.getByRole("button", { name: "Cancel 3 signed payments" }).click();
  await b.page.getByRole("button", { name: "Done" }).waitFor({ timeout: 240_000 });
  await shot(b.page, "S4", "stop-done");
  expect(b.wallet.state.signed - signedBefore).toBe(3);
  for (const k of [1, 2, 3]) {
    const nonce = await layby.nonceOf(id, k);
    expect(await token.authorizationState(wallets.buyer.address, nonce), `authorisation ${k} cancelled`).toBe(true);
  }
  const p0 = await layby.plan(id);
  expect(Number(p0.paidCount)).toBe(0);
  await b.page.getByRole("button", { name: "Done" }).click();
  await b.page.reload();
  await expect(b.page.getByRole("heading", { name: "Future payments stopped" })).toBeVisible({ timeout: 60_000 });
  await shot(b.page, "S4", "stopped");

  // Payment 1's window closes at start + interval + grace; then anyone (the collector) forecloses.
  const l = await layby.listing(id);
  const vb = Number(p0.start) + Number(l.interval) + Number(l.grace);
  const bBal = await token.balanceOf(wallets.buyer.address);
  await untilChain(vb, "payment 1 window to close");
  await until(async () => Number(await layby.status(id)) !== 2 || (await chainNow()) > vb + 90, { what: "foreclose" });
  if (Number(await layby.status(id)) === 2) {
    finding(`collector did not foreclose plan ${id} within 90 s of its window closing`);
    const c = new ethers.Contract(DEP.layby, ["function foreclose(uint256)"], wallets.merchant);
    const tx = await c.foreclose(id);
    await tx.wait();
    record("S4", `merchant: foreclose(${id}) (harness fallback)`, tx.hash);
  }
  expect(STATUS[Number(await layby.status(id))]).toBe("Foreclosed");
  expect((await token.balanceOf(wallets.buyer.address)) - bBal).toBe(U("0.03"));
  await b.page.reload();
  await expect(b.page.getByRole("heading", { name: "Ended after a missed payment" })).toBeVisible({ timeout: 60_000 });
  await shot(b.page, "S4", "foreclosed");
  await recordPlanTxs("S4", id, fromBlock - 5);
  note(`collector log for plan ${id}: ${JSON.stringify(collectorSince(mark).filter((x) => String(x.id) === String(id)))}`);
  expect(pageErrors(b.errors)).toEqual([]);
  await b.context.close();
});

test("5. smart account: create, fund, checkout batch, collector UserOps, revoke on another plan", async ({ browser }) => {
  const ctx = { scenario: "S5" };
  // Reuse D/E listed by an earlier interrupted run (S5_D / S5_E env, or .results/state.json), else list them.
  const st = readState();
  const reuse = async (id, price) => {
    if (!id || STATUS[Number(await layby.status(id))] !== "Listed") return null;
    const listing = await layby.listing(id);
    return listing.price === U(price) && listing.merchant === wallets.merchant.address ? { id: Number(id), listing } : null;
  };
  let D = await reuse(process.env.S5_D || st.s5D, TERMS.price);
  let E = await reuse(process.env.S5_E || st.s5E, "0.05");
  if (!D || !E) {
    const m = await rolePage(browser, "merchant", ctx, "/sell");
    D ||= await listViaSell(m.page, "S5", { ...NAMES.D, ...TERMS });
    E ||= await listViaSell(m.page, "S5", { ...NAMES.E, ...TERMS, price: "0.05" });
    await m.context.close();
  } else note(`reusing listings D=${D.id}, E=${E.id}`);
  writeState({ s5D: D.id, s5E: E.id });
  await topUpBuyer("S5", "0.25", "0.12");
  const sa = await accountOf(wallets.buyer.address);
  const acct = new ethers.Contract(sa, ACCOUNT_ABI, provider);
  const fromBlock = await provider.getBlockNumber();
  const mark = collectorMark();

  const b = await rolePage(browser, "buyer", ctx, "/account");
  if ((await provider.getCode(sa)) === "0x") {
    await b.page.getByRole("button", { name: "Create smart account" }).click();
    await b.page.getByText("Smart account created").first().waitFor({ timeout: 180_000 });
    expect(await provider.getCode(sa)).not.toBe("0x");
  } else note("smart account already existed");
  await b.page.getByRole("button", { name: "Add tUSD8" }).waitFor({ timeout: 60_000 });
  await shot(b.page, "S5", "account-created");
  const t0 = await token.balanceOf(sa);
  await b.page.getByLabel("Amount in tUSD8").fill("0.25");
  await b.page.getByRole("button", { name: "Add tUSD8" }).click();
  await b.page.getByText("tUSD8 added to your smart account").first().waitFor({ timeout: 180_000 });
  expect((await token.balanceOf(sa)) - t0).toBe(U("0.25"));
  const g0 = await provider.getBalance(sa);
  await b.page.getByLabel("Amount in tQDAY").fill("0.05");
  await b.page.getByRole("button", { name: "Add tQDAY" }).click();
  await b.page.getByText("tQDAY added for fees").first().waitFor({ timeout: 180_000 });
  expect((await provider.getBalance(sa)) - g0).toBe(ethers.parseEther("0.05"));
  await shot(b.page, "S5", "account-funded");

  async function saCheckout(item, label) {
    await b.page.goto(`/item/${item.id}`);
    await b.page.getByRole("radio", { name: /Smart account/ }).click();
    const start = b.page.getByRole("button", { name: "Start with smart account" });
    await expect(start).toBeEnabled({ timeout: 60_000 });
    await start.click();
    await shot(b.page, "S5", `${label}-batch-sheet`);
    await b.page.getByRole("button", { name: "Confirm in wallet" }).click();
    await b.page.getByText("Your plan has started").waitFor({ timeout: 180_000 });
    await shot(b.page, "S5", `${label}-success`);
    const p = await layby.plan(item.id);
    expect(STATUS[Number(p.status)]).toBe("Active");
    expect(Number(p.mode)).toBe(1);
    expect(p.buyer.toLowerCase()).toBe(sa.toLowerCase());
    const s = await acct.sessions(DEP.collector, item.id);
    expect(s.target.toLowerCase()).toBe(DEP.layby.toLowerCase());
    expect(Number(s.usesLeft)).toBe(3);
    return p;
  }
  const pD = await saCheckout(D, "D");
  expect(pD.paid).toBe(U("0.05"));
  const pE = await saCheckout(E, "E");

  // Revoke the collector's key on plan E from the Account page
  await b.page.goto("/account");
  const revoke = b.page.getByRole("button", { name: `Revoke the collector's key for plan ${E.id}` });
  await revoke.waitFor({ timeout: 60_000 });
  await shot(b.page, "S5", "keys");
  await revoke.click();
  await b.page.getByRole("button", { name: "Revoke the key" }).click();
  await b.page.getByText(`Key for plan ${E.id} revoked`).first().waitFor({ timeout: 180_000 });
  expect(Number((await acct.sessions(DEP.collector, E.id)).usesLeft)).toBe(0);
  expect(Number((await acct.sessions(DEP.collector, D.id)).usesLeft)).toBe(3);
  await shot(b.page, "S5", "revoked");

  // The collector pays D through UserOps; E is left alone and forecloses after payment 1's window.
  for (const k of [1, 2, 3]) {
    const ok = await waitPaid("S5", D.id, k, { allowFallback: false });
    expect(ok, `collector UserOp for plan ${D.id} k=${k}`).toBe(true);
    if (k === 1) {
      expect(Number((await layby.plan(E.id)).paidCount)).toBe(0);
      await b.page.goto(`/plan/${D.id}`);
      await expect(b.page.getByText(/Payment 1 of 3 paid from the smart account/).first()).toBeVisible({ timeout: 60_000 });
      await shot(b.page, "S5", "D-userop-1");
    }
  }
  expect(STATUS[Number(await layby.status(D.id))]).toBe("PaidOff");
  expect((await pass.ownerOf(D.listing.tokenId)).toLowerCase()).toBe(sa.toLowerCase());
  const logsD = await recordPlanTxs("S5", D.id, fromBlock - 5);
  for (const e of logsD.filter((x) => x.name === "Paid" && Number(x.args[1]) > 0)) {
    const tx = await provider.getTransaction(e.tx);
    expect(tx.to.toLowerCase()).toBe(DEP.entryPoint.toLowerCase());
    expect(tx.from.toLowerCase()).toBe(DEP.collector.toLowerCase());
  }
  await b.page.reload();
  await expect(b.page.getByRole("heading", { name: "Paid off" })).toBeVisible({ timeout: 60_000 });
  await shot(b.page, "S5", "D-paid-off");

  const vbE = Number(pE.start) + 240;
  await untilChain(vbE + 20, "plan E window to close");
  await until(async () => Number(await layby.status(E.id)) !== 2, { what: `foreclose of plan ${E.id}`, timeout: 120_000 }).catch(() =>
    finding(`plan ${E.id} not foreclosed 2 min after its window closed`),
  );
  expect(STATUS[Number(await layby.status(E.id))]).toBe("Foreclosed");
  await recordPlanTxs("S5", E.id, fromBlock - 5);
  await b.page.goto(`/plan/${E.id}`);
  await expect(b.page.getByRole("heading", { name: "Ended after a missed payment" })).toBeVisible({ timeout: 60_000 });
  await shot(b.page, "S5", "E-foreclosed");
  note(`collector log: ${JSON.stringify(collectorSince(mark).filter((x) => [String(D.id), String(E.id)].includes(String(x.id))))}`);
  expect(pageErrors(b.errors)).toEqual([]);
  await b.context.close();
});

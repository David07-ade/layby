// Records demo footage of the live Layby site. Usage: node record.mjs <clip> [<clip> ...]
// Clips: landing docs sell checkout (checkout also records collect) dashboard account explorer
// One Chromium at a time; each clip is one or more recorded segments, trimmed and joined (see lib.mjs).
import { chromium } from "@playwright/test";
import { ethers } from "ethers";
import {
  SITE, EXPLORER, DEP, H, Clip, wallets, token, layby, provider, accountOf, STATUS, fmt, sleep, chainNow, until, untilChain, txUrl,
  readState, writeState, installWallet, moveTo, clickOn, hoverOn, scrollTo, scrollToEl, drag, goConnected,
} from "./lib.mjs";

const U = (s) => ethers.parseUnits(s, 6);
const ITEM = { name: "Lagos Tech Fest, day pass", kind: "Event pass", price: "0.20", down: 25, count: 3, interval: 120, grace: 120 };

/** Wait for the page to finish loading data: no skeletons for a moment. */
async function settled(page, ms = 600) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForFunction(() => !document.querySelector(".animate-pulse, [class*='skeleton']"), null, { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(ms);
}

// ------------------------------------------------------------------ 1. landing
async function landing(browser) {
  const clip = new Clip("landing");
  await clip.segment(browser, "home", null, async (s) => {
    const { page } = s;
    await page.goto(SITE + "/?demo=0", { waitUntil: "domcontentloaded" });
    await page.locator("h1").first().waitFor();
    await page.waitForTimeout(100);
    s.begin();
    s.mark("page load starts, hero animation");
    await page.mouse.move(s.mouse.x, s.mouse.y);
    await page.waitForTimeout(2500);
    await moveTo(s, 1240, 560, { ms: 1400 });
    await page.waitForTimeout(2600);
    s.mark("scroll to How a plan works");
    await scrollToEl(s, page.locator("#how"), { at: 0.1, ms: 2200 });
    await page.waitForTimeout(1200);
    const car = page.getByRole("region", { name: "How a plan works, step by step" }).or(page.locator('[aria-label="How a plan works, step by step"]')).first();
    const b = await car.boundingBox();
    s.mark("drag the carousel");
    await drag(s, b.x + b.width * 0.7, b.y + Math.min(160, b.height / 2), -520, { ms: 1100 });
    await page.waitForTimeout(1500);
    s.mark("For sale");
    await scrollToEl(s, page.locator("#featured"), { at: 0.1, ms: 2000 });
    await page.waitForTimeout(2200);
    s.mark("safety section");
    await scrollToEl(s, page.locator("#safety"), { at: 0.1, ms: 2000 });
    await page.waitForTimeout(2800);
    s.mark("FAQ");
    await scrollToEl(s, page.locator("#faq"), { at: 0.1, ms: 2000 });
    await page.waitForTimeout(1000);
    const q = page.locator("#faq").locator("xpath=ancestor::section[1]").locator("button[aria-expanded='false']").first();
    s.mark("open a question");
    await clickOn(s, q);
    await page.waitForTimeout(3000);
    await moveTo(s, 1500, 900, { ms: 900 });
    await page.waitForTimeout(800);
  });
  clip.finish({ what: "Live home page: hero animation, How a plan works carousel (mouse drag), For sale, safety section, FAQ with one question opened." });
}

// ------------------------------------------------------------------ 8. docs
async function docs(browser) {
  const clip = new Clip("docs");
  for (const [url, label] of [["/how", "how"], ["/docs", "docs"], ["/spec", "spec"]]) {
    await clip.segment(browser, label, null, async (s) => {
      const { page } = s;
      await page.goto(SITE + url + "?demo=0", { waitUntil: "networkidle" }).catch(() => {});
      await settled(page, 800);
      await page.mouse.move(1500, 700);
      s.mouse = { x: 1500, y: 700 };
      s.begin();
      s.mark(`${url} top`);
      await page.waitForTimeout(1800);
      if (label === "how") {
        for (const id of ["wallet", "account", "missed"]) {
          await scrollToEl(s, page.locator(`#${id}`), { at: 0.12, ms: 2000 });
          s.mark(`/how #${id}`);
          await page.waitForTimeout(2200);
        }
      } else if (label === "docs") {
        await scrollToEl(s, page.locator("#contracts"), { at: 0.12, ms: 2000 });
        s.mark("contracts table");
        await page.waitForTimeout(1500);
        await hoverOn(s, page.locator('[aria-label="Deployed contracts"] li').first(), { ms: 800, pause: 1500 });
        await scrollToEl(s, page.locator("#checkout"), { at: 0.12, ms: 2200 });
        s.mark("code block: checkout with EIP-3009 signatures");
        await page.waitForTimeout(3500);
      } else {
        for (const id of ["states", "windows", "safety"]) {
          await scrollToEl(s, page.locator(`#${id}`), { at: 0.12, ms: 1800 });
          s.mark(`/spec #${id}`);
          await page.waitForTimeout(1800);
        }
      }
    });
  }
  clip.finish({ what: "Learn pages: /how walk-throughs, /docs contracts list and a code block, /spec states/windows/safety." });
}

// ------------------------------------------------------------------ 2. sell
async function sell(browser) {
  const clip = new Clip("sell");
  let result = {};
  await clip.segment(browser, "sell", null, async (s) => {
    const { page } = s;
    const w = await installWallet(page, "merchant", { txDelay: 900 });
    w.state.onTx = (r) => s.mark(`tx sent: ${r.what}`, { tx: r.hash, explorer: txUrl(r.hash) });
    await goConnected(s, w, "/sell?demo=0");
    await settled(page, 1000);
    await page.mouse.move(1300, 300);
    s.mouse = { x: 1300, y: 300 };
    s.begin();
    s.mark("Sell page, merchant connected");
    await page.waitForTimeout(1500);
    await clickOn(s, page.getByText("Demo: 4 payments, 2 min apart"));
    s.mark("preset: Demo, 2 min apart");
    const name = page.getByLabel("Item name");
    await clickOn(s, name);
    await name.fill("");
    await name.pressSequentially(ITEM.name, { delay: 45 });
    await clickOn(s, page.getByLabel("Price in tUSD8"));
    await page.getByLabel("Price in tUSD8").fill("");
    await page.getByLabel("Price in tUSD8").pressSequentially(ITEM.price, { delay: 90 });
    await clickOn(s, page.getByLabel("Instalments"));
    await page.getByLabel("Instalments").fill("");
    await page.getByLabel("Instalments").pressSequentially("3", { delay: 90 });
    await clickOn(s, page.getByLabel("Grace period, seconds"));
    await page.getByLabel("Grace period, seconds").fill("");
    await page.getByLabel("Grace period, seconds").pressSequentially("120", { delay: 90 });
    await page.waitForTimeout(500);
    s.mark("preview timeline");
    await hoverOn(s, page.locator("form").getByText(/^Buyers see/).first(), { ms: 900, pause: 2800 });
    const before = Number(await layby.listingCount());
    s.mark("click Mint and list");
    await clickOn(s, page.getByRole("button", { name: "Mint and list" }));
    await page.getByText("Listed. It's in the shop now.").first().waitFor({ timeout: 240_000 });
    s.mark("toast: Listed. It's in the shop now.");
    await moveTo(s, 1500, 760, { ms: 900 });
    await page.waitForTimeout(2500);
    await scrollToEl(s, page.locator("#listings"), { at: 0.15, ms: 1600 });
    await page.waitForTimeout(3000);
    const id = await until(async () => {
      const n = Number(await layby.listingCount());
      return n > before ? n : 0;
    }, { what: "new listing", timeout: 60_000 });
    const l = await layby.listing(id);
    result = { listing_id: id, token_id: String(l.tokenId), txs: w.state.txs.map((t) => ({ what: t.what, hash: t.hash, explorer: txUrl(t.hash) })) };
    writeState({ listing: id, tokenId: String(l.tokenId), sellTxs: result.txs });
  });
  clip.finish({ what: `Merchant lists "${ITEM.name}" at 0.20 tUSD8, 25% down, 3 payments 2 min apart, 2 min grace, via the Demo preset; preview timeline; mint/approve/list tx toasts.`, ...result });
}

// ------------------------------------------------------------------ 3 + 4. checkout and collect
async function topUp(tusd, qday) {
  const b = wallets.buyer.address;
  const needT = U(tusd) - (await token.balanceOf(b));
  const out = [];
  if (needT > 0n) {
    const tx = await token.connect(wallets.merchant).transfer(b, needT);
    await tx.wait();
    out.push({ what: `fund buyer ${fmt(needT)} tUSD8 from merchant`, hash: tx.hash, explorer: txUrl(tx.hash) });
  }
  const needG = ethers.parseEther(qday) - (await provider.getBalance(b));
  if (needG > 0n) {
    const tx = await wallets.merchant.sendTransaction({ to: b, value: needG });
    await tx.wait();
    out.push({ what: `fund buyer ${ethers.formatEther(needG)} tQDAY`, hash: tx.hash, explorer: txUrl(tx.hash) });
  }
  return out;
}

async function paidTx(id, k, fromBlock) {
  const latest = await provider.getBlockNumber();
  const topic = ethers.zeroPadValue(ethers.toBeHex(id), 32);
  for (let a = fromBlock; a <= latest; a += 1000) {
    const logs = await provider.getLogs({ address: DEP.layby, topics: [null, topic], fromBlock: a, toBlock: Math.min(latest, a + 999) });
    for (const lg of logs) {
      const ev = layby.interface.parseLog(lg);
      if (ev?.name === "Paid" && Number(ev.args[1]) === k) return { hash: lg.transactionHash, block: lg.blockNumber };
    }
  }
  return null;
}

async function checkout(browser) {
  const st = readState();
  const id = st.listing;
  if (!id || STATUS[Number(await layby.status(id))] !== "Listed") throw new Error("no listed item from the sell clip");
  const funding = await topUp("0.20", "0.05");
  const clip = new Clip("checkout");
  let planStart = 0;
  let fromBlock = 0;
  let checkoutTx = null;
  await clip.segment(browser, "checkout", null, async (s) => {
    const { page } = s;
    const w = await installWallet(page, "buyer", { signDelay: 1500, txDelay: 800 });
    w.state.onSign = (n) => s.mark(`signature ${n} of 4 prompt`);
    w.state.onTx = (r) => s.mark(`tx sent: ${r.what}`, { tx: r.hash, explorer: txUrl(r.hash) });
    await goConnected(s, w, "/shop?demo=0");
    await settled(page, 1000);
    await page.mouse.move(1500, 250);
    s.mouse = { x: 1500, y: 250 };
    s.begin();
    s.mark("Shop");
    await page.waitForTimeout(1500);
    s.mark("open the item");
    await clickOn(s, page.locator(`a[href="/item/${id}"]`).first());
    await settled(page, 800);
    s.mark("item page");
    await page.waitForTimeout(1200);
    await scrollToEl(s, page.locator("#sched"), { at: 0.12, ms: 1500 }).catch(() => {});
    await page.waitForTimeout(1500);
    fromBlock = await provider.getBlockNumber();
    await clickOn(s, page.getByRole("button", { name: "Sign 4 payments" }));
    s.mark("signing drawer opens");
    await page.waitForTimeout(1800);
    await clickOn(s, page.getByRole("button", { name: "Start signing" }));
    await page.getByText("Your plan has started").waitFor({ timeout: 180_000 });
    s.mark("success screen");
    checkoutTx = w.state.txs.find((t) => t.what === "checkoutWithAuths");
    await moveTo(s, 1600, 500, { ms: 800 });
    await page.waitForTimeout(2000);
    await scrollToEl(s, page.locator("#receipt"), { at: 0.15, ms: 1500 });
    s.mark("receipt + QR");
    await page.waitForTimeout(3500);
  });
  const p = await layby.plan(id);
  planStart = Number(p.start);
  writeState({ planStart, fromBlock, checkoutTx: checkoutTx?.hash });
  pending.push(() => clip.finish({
    what: `Buyer opens Shop -> "${ITEM.name}" -> wallet checkout; signing drawer steps through 4 signatures (1.5 s wallet delay each), then checkoutWithAuths; success screen with receipt and QR.`,
    plan_id: id,
    plan_start_chain: planStart,
    funding,
    txs: checkoutTx ? [{ what: "checkoutWithAuths (plan start + down payment 0.05)", hash: checkoutTx.hash, explorer: txUrl(checkoutTx.hash) }] : [],
  }));
}

async function collect(browser) {
  const st = readState();
  const id = st.listing;
  const l = await layby.listing(id);
  const start = Number((await layby.plan(id)).start);
  const fromBlock = st.fromBlock || (await provider.getBlockNumber()) - 2000;
  const clip = new Clip("collect");
  const collections = [];
  const missing = [];
  for (const k of [1, 2, 3]) {
    const va = start + k * Number(l.interval);
    if (Number((await layby.plan(id)).paidCount) < k) await untilChain(va - 25);
    await clip.segment(browser, `payment ${k}`, null, async (s) => {
      const { page } = s;
      const w = await installWallet(page, "buyer");
      await goConnected(s, w, `/plan/${id}?demo=0`);
      await settled(page, 500);
      await page.mouse.move(1650, 820);
      s.mouse = { x: 1650, y: 820 };
      const loaded = Date.now() - s.t0;
      // the timeline marks each collected payment "Paid"; wait until k+1 rows (down payment + k) say so
      const paidRows = (n) =>
        page.waitForFunction((n) => [...document.querySelectorAll('section[aria-labelledby="tl"] *')].filter((e) => e.children.length === 0 && e.textContent.trim() === "Paid").length >= n, n, { timeout: 60_000, polling: 250 });
      const deadline = Date.now() + 4 * 60_000 + Math.max(0, (va - (await chainNow())) * 1000);
      let chainAt = 0;
      let p = await layby.plan(id);
      while (Number(p.paidCount) < k && Date.now() < deadline) {
        await sleep(2000);
        p = await layby.plan(id);
      }
      if (Number(p.paidCount) < k) {
        missing.push({ k, window_opens_chain: va, note: "not collected within 4 minutes of the due window; recording stopped (not collected by us)" });
        s.begin();
        s.mark(`payment ${k} NOT collected within 4 min`);
        await page.waitForTimeout(3000);
        return;
      }
      chainAt = Date.now() - s.t0;
      const tx = await paidTx(id, k, fromBlock - 5);
      s.mark(`payment ${k} collected on chain`, { tx: tx?.hash, explorer: tx && txUrl(tx.hash) });
      await paidRows(k + 1).catch(() => {});
      const ui = Date.now() - s.t0;
      s.mark(`payment ${k} collected (page shows ${k + 1} of 4 paid)`);
      s.start = Math.max(loaded, Math.min(chainAt, ui) - 6000);
      const blk = tx ? await provider.getBlock(tx.block) : null;
      collections.push({ k, tx: tx?.hash, explorer: tx && txUrl(tx.hash), block: tx?.block, chain_time: blk?.timestamp, window_opens_chain: va, seconds_after_window_opened: blk ? blk.timestamp - va : null, recorded_utc: new Date(s.t0 + chainAt).toISOString() });
      await page.waitForTimeout(k === 3 ? 2500 : 5000);
      if (k === 3) {
        await page.getByRole("heading", { name: "Paid off" }).waitFor({ timeout: 60_000 }).catch(() => {});
        await scrollToEl(s, page.getByRole("heading", { name: "Paid off" }), { at: 0.3, ms: 1400 }).catch(() => {});
        s.mark("Paid off / released");
        await page.waitForTimeout(5000);
      }
    });
    if (missing.length) break;
  }
  const p = await layby.plan(id);
  clip.finish({
    what: `Plan ${id} page while the GitHub Actions collector collects payments 1..3; segments around each collection, then Paid off (item released).`,
    plan_id: id,
    final_status: STATUS[Number(p.status)],
    collections,
    missing,
  });
  writeState({ collections, collectMissing: missing });
}

// ------------------------------------------------------------------ 5. dashboard
async function dashboard(browser) {
  const clip = new Clip("dashboard");
  await clip.segment(browser, "dashboard", null, async (s) => {
    const { page } = s;
    const w = await installWallet(page, "buyer");
    await goConnected(s, w, "/?demo=0");
    await settled(page, 1500);
    await page.mouse.move(1500, 300);
    s.mouse = { x: 1500, y: 300 };
    s.begin();
    s.mark("dashboard, balance card");
    await page.waitForTimeout(1500);
    await hoverOn(s, page.locator("#bal").locator(".."), { ms: 900, pause: 1200 });
    await clickOn(s, page.getByRole("button", { name: "Receive" }));
    s.mark("Receive QR modal open");
    await page.waitForTimeout(3000);
    await page.keyboard.press("Escape");
    s.mark("Receive modal closed");
    await page.waitForTimeout(1000);
    await scrollToEl(s, page.locator("#mine"), { at: 0.12, ms: 1500 });
    const car = page.locator('section[aria-label="Your plans"]').first();
    if (await car.count()) {
      const b = await car.boundingBox();
      s.mark("drag the plans carousel");
      await drag(s, b.x + b.width * 0.75, b.y + Math.min(140, b.height / 2), -560, { ms: 1100 });
      await page.waitForTimeout(1500);
      await drag(s, b.x + b.width * 0.3, b.y + Math.min(140, b.height / 2), 560, { ms: 1100 });
      await page.waitForTimeout(1000);
    }
    await scrollToEl(s, page.locator("#act"), { at: 0.12, ms: 1500 });
    await page.waitForTimeout(1200);
    await clickOn(s, page.locator('[aria-label="Filter activity"]').getByText("Collected").first());
    s.mark("activity filter: Collected");
    await page.waitForTimeout(2200);
    await clickOn(s, page.locator('[aria-label="Filter activity"]').getByText("Refunds").first());
    s.mark("activity filter: Refunds");
    await page.waitForTimeout(2200);
    await scrollTo(s, 0, 1400);
    await clickOn(s, page.getByRole("button", { name: "Use dark theme" }));
    s.mark("dark mode on");
    await page.waitForTimeout(2500);
    await scrollToEl(s, page.locator("#mine"), { at: 0.12, ms: 1500 });
    await page.waitForTimeout(2000);
  });
  clip.finish({ what: "Buyer dashboard after payoff: balance card, Receive QR modal open/close, plans carousel drag, activity filters Collected then Refunds, dark-mode toggle near the end." });
}

// ------------------------------------------------------------------ 6. account
async function account(browser) {
  const clip = new Clip("account");
  const st = readState();
  const extra = {};
  // Optional smart-account plan (0.20): list off camera, check out from the account on camera.
  if (st.accountPlan == null && process.env.ACCOUNT_PLAN === "1") {
    const m = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const mp = await m.newPage();
    const mw = await installWallet(mp, "merchant");
    const seg0 = { page: mp, mouse: { x: 0, y: 0 } };
    await goConnected(seg0, mw, "/sell?demo=0");
    await mp.getByText("Demo: 4 payments, 2 min apart").click();
    await mp.getByLabel("Item name").fill("Accra design workshop seat");
    await mp.getByLabel("Kind").selectOption("Course seat").catch(() => {});
    await mp.getByLabel("Price in tUSD8").fill("0.20");
    await mp.getByLabel("Instalments").fill("3");
    await mp.getByLabel("Grace period, seconds").fill("120");
    const before = Number(await layby.listingCount());
    await mp.getByRole("button", { name: "Mint and list" }).click();
    await mp.getByText("Listed. It's in the shop now.").first().waitFor({ timeout: 240_000 });
    const aid = await until(async () => (Number(await layby.listingCount()) > before ? Number(await layby.listingCount()) : 0), { timeout: 60_000 });
    extra.account_listing_txs = mw.state.txs.map((t) => ({ what: t.what, hash: t.hash, explorer: txUrl(t.hash) }));
    await m.close();
    const sa = await accountOf(wallets.buyer.address);
    const need = U("0.20") - (await token.balanceOf(sa));
    extra.funding = await topUp(fmt(need > 0n ? need : 0n), "0.05");
    writeState({ accountPlan: aid, accountNeed: fmt(need > 0n ? need : 0n) });
    await clip.segment(browser, "fund + smart-account checkout", null, async (s) => {
      const { page } = s;
      const w = await installWallet(page, "buyer", { txDelay: 800 });
      w.state.onTx = (r) => s.mark(`tx sent: ${r.what}`, { tx: r.hash, explorer: txUrl(r.hash) });
      await goConnected(s, w, "/account?demo=0");
      await settled(page, 1200);
      await page.mouse.move(1500, 300);
      s.mouse = { x: 1500, y: 300 };
      s.begin();
      s.mark("Account page: smart account card");
      await page.waitForTimeout(2000);
      if (need > 0n) {
        const amt = page.getByLabel("Amount in tUSD8");
        await clickOn(s, amt);
        await amt.fill("");
        await amt.pressSequentially(fmt(need), { delay: 80 });
        await clickOn(s, page.getByRole("button", { name: "Add tUSD8" }));
        await page.getByText("tUSD8 added to your smart account").first().waitFor({ timeout: 180_000 });
        s.mark("tUSD8 added to smart account");
        await page.waitForTimeout(2000);
      }
      await page.goto(`${SITE}/item/${aid}`);
      await settled(page, 800);
      await clickOn(s, page.getByRole("radio", { name: /Smart account/ }));
      s.mark("pay with: Smart account");
      const startBtn = page.getByRole("button", { name: "Start with smart account" });
      await startBtn.waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.includes("Start with smart account") && !b.disabled), null, { timeout: 60_000 });
      await clickOn(s, startBtn);
      s.mark("batch drawer");
      await page.waitForTimeout(2000);
      await clickOn(s, page.getByRole("button", { name: "Confirm in wallet" }));
      await page.getByText("Your plan has started").waitFor({ timeout: 180_000 });
      s.mark("success: plan started from smart account");
      await page.waitForTimeout(3000);
      extra.account_plan_txs = w.state.txs.map((t) => ({ what: t.what, hash: t.hash, explorer: txUrl(t.hash) }));
    });
    extra.account_plan_id = aid;
    writeState({ accountPlanTxs: extra.account_plan_txs });
  }
  await clip.segment(browser, "account + keys", null, async (s) => {
    const { page } = s;
    const w = await installWallet(page, "buyer");
    await goConnected(s, w, "/account?demo=0");
    await settled(page, 1500);
    await page.mouse.move(1500, 300);
    s.mouse = { x: 1500, y: 300 };
    s.begin();
    s.mark("Account page");
    await page.waitForTimeout(2500);
    await scrollToEl(s, page.locator("#keys"), { at: 0.12, ms: 1800 });
    s.mark("Collector keys: one per plan");
    await page.waitForTimeout(2500);
    const rv = page.getByRole("button", { name: /Revoke the collector's key for plan/ }).first();
    if (await rv.count()) {
      await hoverOn(s, rv, { ms: 900, pause: 1200 });
      await clickOn(s, rv);
      s.mark("revoke sheet open (not confirmed)");
      await page.waitForTimeout(3000);
      await clickOn(s, page.getByRole("dialog").getByRole("button").filter({ hasNotText: /Revoke the key/ }).last());
      s.mark("revoke sheet closed");
      await page.waitForTimeout(1500);
    } else s.mark("no active key: only Ended keys shown");
  });
  clip.finish({ what: "Smart account: Account page with balance and the per-plan collector keys; the Revoke button opens its sheet, closed without revoking.", ...extra });
}

// ------------------------------------------------------------------ 7. explorer
async function explorer(browser) {
  const st = readState();
  const clip = new Clip("explorer");
  const collectTx = st.collections?.[0]?.tx;
  const pages = [
    ["contract", `${EXPLORER}/address/${DEP.layby}?tab=contract`],
    ["checkout tx", `${EXPLORER}/tx/${st.checkoutTx}`],
    ["collect tx", `${EXPLORER}/tx/${collectTx}`],
  ].filter(([, u]) => !u.endsWith("undefined"));
  for (const [label, url] of pages) {
    await clip.segment(browser, label, null, async (s) => {
      const { page } = s;
      await page.goto(url, { waitUntil: "networkidle", timeout: 90_000 }).catch(() => {});
      await page.waitForTimeout(3000);
      await page.mouse.move(1500, 400);
      s.mouse = { x: 1500, y: 400 };
      s.begin();
      s.mark(`${label}: ${url}`);
      await page.waitForTimeout(2500);
      if (label === "contract") {
        const code = page.getByText(/pragma solidity|Contract source code|Verified/i).first();
        if (await code.count()) await scrollToEl(s, code, { at: 0.2, ms: 2000 });
        else await scrollTo(s, 600, 2000);
        s.mark("verified source");
        await page.waitForTimeout(3000);
        await scrollTo(s, (await page.evaluate(() => window.scrollY)) + 700, 2500);
        await page.waitForTimeout(2500);
      } else {
        await scrollTo(s, 450, 2000);
        await page.waitForTimeout(3500);
      }
    });
  }
  clip.finish({ what: "Aevum explorer: Layby contract (verified source), the checkout tx and a collect tx.", urls: pages.map(([l, u]) => ({ label: l, url: u })) });
}

const pending = []; // encodes deferred until the end of the run (checkout -> collect is time-critical)
const CLIPS = { landing, docs, sell, checkout, collect, dashboard, account, explorer };
const browser = await chromium.launch({ headless: true });
try {
  for (const c of process.argv.slice(2)) {
    console.log("== clip", c);
    await CLIPS[c](browser);
  }
  for (const f of pending) f();
} finally {
  await browser.close();
}

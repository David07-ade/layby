// Shared steps for the live specs: pages with a role's wallet, screenshots, mint-and-list through Sell,
// and reading a plan's on-chain history for the tx log.
import path from "node:path";
import { readFileSync, existsSync, statSync } from "node:fs";
import { ethers } from "ethers";
import { installWallet, connect } from "./wallet.mjs";
import { SHOTS, COLLECTOR_LOG, DEP, layby, provider, record, sent, chainNow, until } from "./chain.mjs";

/** A fresh context + page for `role`, connected through the app's own connect sheet. */
export async function rolePage(browser, role, ctx, start = "/") {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const w = await installWallet(page, role, ctx);
  await page.goto(start + (start.includes("?") ? "&" : "?") + "demo=0");
  await connect(page);
  return { page, context, wallet: w, errors };
}

let shotN = 0;
export async function shot(page, scenario, name) {
  shotN++;
  const file = path.join(SHOTS, `${scenario}-${String(shotN).padStart(2, "0")}-${name}.png`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

/** Merchant: Sell → fill the form → Mint and list. Returns the new listing id and tokenId. */
export async function listViaSell(page, scenario, f) {
  const before = Number(await layby.listingCount());
  await page.getByRole("link", { name: "Sell" }).first().click();
  await page.getByRole("button", { name: "Mint and list" }).waitFor();
  await page.getByLabel("Item name").fill(f.name);
  await page.getByLabel("Kind").selectOption(f.kind || "Event pass");
  await page.getByLabel("Price in tUSD8").fill(f.price);
  await page.getByLabel("Down payment %").fill(String(f.down));
  await page.getByLabel("Instalments").fill(String(f.count));
  await page.getByLabel("Time between payments").selectOption(String(f.interval));
  await page.getByLabel("Grace period, seconds").fill(String(f.grace));
  await page.getByLabel("Restock fee %").fill(String(f.restock));
  await shot(page, scenario, "sell-form");
  await page.getByRole("button", { name: "Mint and list" }).click();
  await page.getByText("Listed. It's in the shop now.").first().waitFor({ timeout: 240_000 });
  const id = await until(async () => {
    const n = Number(await layby.listingCount());
    return n > before ? n : 0;
  }, { what: "listingCount to grow", timeout: 60_000 });
  const l = await layby.listing(id);
  await shot(page, scenario, `listed-${id}`);
  return { id, listing: l };
}

/** Byte offset into the running collector's log, to show what it did during a test. */
export const collectorMark = () => (existsSync(COLLECTOR_LOG) ? statSync(COLLECTOR_LOG).size : 0);
export function collectorSince(mark) {
  if (!existsSync(COLLECTOR_LOG)) return [];
  const buf = readFileSync(COLLECTOR_LOG);
  return buf
    .subarray(mark)
    .toString("utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return { raw: l };
      }
    });
}

const EVENT_NAMES = ["PlanStarted", "Paid", "PaidOff", "Cancelled", "Foreclosed"];
/** All Layby events for plan `id` from `fromBlock`, in ≤1000-block chunks. */
export async function planLogs(id, fromBlock) {
  const latest = await provider.getBlockNumber();
  const topic = ethers.zeroPadValue(ethers.toBeHex(id), 32);
  const out = [];
  for (let a = fromBlock; a <= latest; a += 1000) {
    const logs = await provider.getLogs({ address: DEP.layby, topics: [null, topic], fromBlock: a, toBlock: Math.min(latest, a + 999) });
    for (const lg of logs) {
      try {
        const ev = layby.interface.parseLog(lg);
        if (ev && EVENT_NAMES.includes(ev.name)) out.push({ name: ev.name, args: ev.args, tx: lg.transactionHash, block: lg.blockNumber });
      } catch {
        /* other event */
      }
    }
  }
  return out;
}

/** Writes the txs of a plan's events that the UI wallet didn't send (collector, harness) to the log. */
export async function recordPlanTxs(scenario, id, fromBlock) {
  const mine = new Set(sent.map((s) => s.hash.toLowerCase()));
  const logs = await planLogs(id, fromBlock);
  const seen = new Set();
  for (const e of logs) {
    const h = e.tx.toLowerCase();
    if (mine.has(h) || seen.has(h + e.name)) continue;
    seen.add(h + e.name);
    const tx = await provider.getTransaction(e.tx);
    const by = tx.from.toLowerCase() === DEP.collector.toLowerCase() ? "collector" : tx.from.slice(0, 10);
    const label = e.name === "Paid" ? `Paid k=${e.args[1]}` : e.name;
    record(scenario, `${by}: ${label} on plan ${id}${tx.to.toLowerCase() === DEP.entryPoint.toLowerCase() ? " (UserOp via EntryPoint.handleOps)" : ""}`, e.tx);
  }
  return logs;
}

export { chainNow };

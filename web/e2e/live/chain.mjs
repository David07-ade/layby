// Node-side chain helpers for the live e2e tests. Keys are read from ../.env here and never leave
// this process: they are not logged, not written anywhere and never sent to the page.
import { readFileSync, appendFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { ethers } from "ethers";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "../../..");
export const DEP = JSON.parse(readFileSync(path.join(ROOT, "deployments/aevum.json"), "utf8"));
export const RPC = "https://rpc-test.qday.info";
export const EXPLORER = "https://explorer-test.qday.info";
export const SHOTS = path.join(ROOT, ".superpowers/sdd/2026-12-07-layby/shots-live");
export const LOG_MD = path.join(ROOT, "deployments/e2e-web.md");
export const COLLECTOR_LOG = path.join(ROOT, ".superpowers/run/collector.log");
mkdirSync(SHOTS, { recursive: true });

function readEnv() {
  const out = {};
  for (const line of readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}
const env = readEnv();

export const provider = new ethers.JsonRpcProvider(RPC, DEP.chainId, { staticNetwork: true, batchMaxCount: 1 });
const keyed = (name) => {
  const k = env[name];
  if (!k) throw new Error(`${name} missing from .env`);
  return new ethers.Wallet(k.startsWith("0x") ? k : "0x" + k, provider);
};
export const wallets = { merchant: keyed("DEPLOYER_KEY"), buyer: keyed("BUYER_KEY"), collector: keyed("COLLECTOR_KEY") };

export const TOKEN_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function transfer(address,uint256) returns (bool)",
  "function authorizationState(address,bytes32) view returns (bool)",
];
export const LAYBY_ABI = [
  "function listingCount() view returns (uint256)",
  "function listing(uint256) view returns (tuple(address merchant,address nft,uint256 tokenId,uint128 price,uint16 downBps,uint8 count,uint32 interval,uint32 grace,uint16 restockBps))",
  "function plan(uint256) view returns (tuple(address buyer,uint8 mode,uint8 status,uint64 start,uint8 paidCount,uint128 paid))",
  "function status(uint256) view returns (uint8)",
  "function nonceOf(uint256,uint8) view returns (bytes32)",
  "function collect(uint256)",
  "function foreclose(uint256)",
  "event Paid(uint256 indexed id, uint8 k, uint128 amount, address by)",
  "event PlanStarted(uint256 indexed id, address buyer, uint8 mode, uint64 start)",
  "event Cancelled(uint256 indexed id, uint256 refund, uint256 restock)",
  "event Foreclosed(uint256 indexed id, uint256 refund, uint256 restock)",
  "event PaidOff(uint256 indexed id)",
];
export const NFT_ABI = ["function ownerOf(uint256) view returns (address)"];
export const FACTORY_ABI = ["function getAddress(address,uint256) view returns (address)"];
export const ACCOUNT_ABI = [
  "function sessions(address,uint256) view returns (tuple(address target,bytes4 selector,uint256 planId,uint48 validAfter,uint48 validUntil,uint32 usesLeft))",
];
export const token = new ethers.Contract(DEP.token, TOKEN_ABI, provider);
export const layby = new ethers.Contract(DEP.layby, LAYBY_ABI, provider);
export const pass = new ethers.Contract(DEP.demoPass, NFT_ABI, provider);
export const factory = new ethers.Contract(DEP.accountFactory, FACTORY_ABI, provider);
/** Counterfactual LaybyAccount of `owner` (ethers.Contract has its own getAddress(), so call by signature). */
export const accountOf = (owner) => factory["getAddress(address,uint256)"](owner, 0n);
export const STATUS = ["None", "Listed", "Active", "PaidOff", "Foreclosed", "Cancelled", "Delisted"];

export const fmt = (v, d = 6) => ethers.formatUnits(v, d);
export const chainNow = async () => Number((await provider.getBlock("latest")).timestamp);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wait (polling) until fn() returns truthy; returns its value. */
export async function until(fn, { timeout = 600_000, every = 4000, what = "condition" } = {}) {
  const t0 = Date.now();
  let last;
  for (;;) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    if (Date.now() - t0 > timeout) throw new Error(`timed out waiting for ${what} (last: ${String(last).slice(0, 200)})`);
    await sleep(every);
  }
}
/** Sleep until chain time >= t. */
export async function untilChain(t, what = "chain time") {
  return until(async () => (await chainNow()) >= t, { timeout: Math.max(60_000, (t - (await chainNow())) * 1000 + 120_000), every: 3000, what });
}

// ---------- tx log (deployments/e2e-web.md)
export function record(scenario, text, hash) {
  if (!existsSync(LOG_MD)) {
    writeFileSync(
      LOG_MD,
      "# Layby web app, live e2e on Aevum testnet (chain 44005)\n\nEvery transaction sent while Playwright drove the real app (`web/e2e/live`). Written by `web/e2e/live/chain.mjs`.\n\n| When (UTC) | Scenario | Step | Tx |\n|---|---|---|---|\n",
    );
  }
  appendFileSync(LOG_MD, `| ${new Date().toISOString().slice(0, 19)} | ${scenario} | ${text.replace(/\|/g, "/")} | [${hash.slice(0, 10)}…](${EXPLORER}/tx/${hash}) |\n`);
}

/** Every tx the injected wallet sent, in order, for the current test. */
export const sent = [];

/** Top the buyer up from the merchant to at least `tusd` tUSD8 and `qday` tQDAY. */
export async function topUpBuyer(scenario, tusd, qday) {
  const b = wallets.buyer.address;
  const needT = ethers.parseUnits(tusd, 6) - (await token.balanceOf(b));
  if (needT > 0n) {
    const tx = await token.connect(wallets.merchant).transfer(b, needT);
    await tx.wait();
    record(scenario, `fund buyer ${fmt(needT)} tUSD8 (test harness)`, tx.hash);
  }
  const needG = ethers.parseEther(qday) - (await provider.getBalance(b));
  if (needG > 0n) {
    const tx = await wallets.merchant.sendTransaction({ to: b, value: needG });
    await tx.wait();
    record(scenario, `fund buyer ${ethers.formatEther(needG)} tQDAY (test harness)`, tx.hash);
  }
}

export async function snapshot() {
  const out = {};
  const sa = await accountOf(wallets.buyer.address);
  const who = { merchant: wallets.merchant.address, buyer: wallets.buyer.address, collector: wallets.collector.address, buyerAccount: sa, fee: DEP.feeRecipient, layby: DEP.layby };
  for (const [k, a] of Object.entries(who)) out[k] = { address: a, tUSD8: fmt(await token.balanceOf(a)), tQDAY: ethers.formatEther(await provider.getBalance(a)) };
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("chain.mjs")) {
  console.log(JSON.stringify(await snapshot(), null, 1));
  const fd = await provider.getFeeData();
  console.log("gasPrice", String(fd.gasPrice), "maxFee", String(fd.maxFeePerGas), "count", String(await layby.listingCount()), "chainNow-local", Math.round(Date.now() / 1000) - (await chainNow()));
}

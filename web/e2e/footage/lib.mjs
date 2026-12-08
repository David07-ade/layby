// Footage recorder for the demo video: drives the live site (https://layby-pay.vercel.app) in one Chromium,
// records 1920x1080 clips with Playwright recordVideo, and writes brand/demo/footage/log.json.
// Keys: only DEPLOYER_KEY (merchant) and BUYER_KEY (buyer) are read from ../.env, in this Node process.
// They are never sent to the page, printed or written anywhere. COLLECTOR_KEY is not read at all.
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { ethers } from "ethers";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "../../..");
export const SITE = "https://layby-pay.vercel.app";
export const RPC = "https://rpc-test.qday.info";
export const EXPLORER = "https://explorer-test.qday.info";
export const DEP = JSON.parse(readFileSync(path.join(ROOT, "deployments/aevum.json"), "utf8"));
export const OUT = path.join(ROOT, "brand/demo/footage");
export const RAW = path.join(here, ".raw"); // raw segments (gitignored)
export const STATE = path.join(here, ".state.json");
mkdirSync(OUT, { recursive: true });
mkdirSync(RAW, { recursive: true });
export const W = 1920;
export const H = 1080;

function readKeys() {
  const out = {};
  for (const line of readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(DEPLOYER_KEY|BUYER_KEY)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}
const keys = readKeys();
export const provider = new ethers.JsonRpcProvider(RPC, DEP.chainId, { staticNetwork: true, batchMaxCount: 1 });
const keyed = (k) => new ethers.Wallet(k.startsWith("0x") ? k : "0x" + k, provider);
export const wallets = { merchant: keyed(keys.DEPLOYER_KEY), buyer: keyed(keys.BUYER_KEY) };

export const token = new ethers.Contract(DEP.token, ["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"], provider);
export const layby = new ethers.Contract(
  DEP.layby,
  [
    "function listingCount() view returns (uint256)",
    "function listing(uint256) view returns (tuple(address merchant,address nft,uint256 tokenId,uint128 price,uint16 downBps,uint8 count,uint32 interval,uint32 grace,uint16 restockBps))",
    "function plan(uint256) view returns (tuple(address buyer,uint8 mode,uint8 status,uint64 start,uint8 paidCount,uint128 paid))",
    "function status(uint256) view returns (uint8)",
    "event Paid(uint256 indexed id, uint8 k, uint128 amount, address by)",
    "event PaidOff(uint256 indexed id)",
  ],
  provider,
);
export const factory = new ethers.Contract(DEP.accountFactory, ["function getAddress(address,uint256) view returns (address)"], provider);
export const accountOf = (owner) => factory["getAddress(address,uint256)"](owner, 0n);
export const STATUS = ["None", "Listed", "Active", "PaidOff", "Foreclosed", "Cancelled", "Delisted"];
export const fmt = (v) => ethers.formatUnits(v, 6);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const chainNow = async () => Number((await provider.getBlock("latest")).timestamp);
export const txUrl = (h) => `${EXPLORER}/tx/${h}`;

export async function until(fn, { timeout = 600_000, every = 3000, what = "condition" } = {}) {
  const t0 = Date.now();
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {}
    if (Date.now() - t0 > timeout) throw new Error(`timed out waiting for ${what}`);
    await sleep(every);
  }
}
export async function untilChain(t) {
  for (;;) {
    const n = await chainNow().catch(() => 0);
    if (n >= t) return n;
    await sleep(Math.min(5000, Math.max(1000, (t - n) * 1000 - 500)));
  }
}

export const readState = () => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {});
export const writeState = (o) => writeFileSync(STATE, JSON.stringify({ ...readState(), ...o }, null, 1));

// ---------------------------------------------------------------- injected wallet
const iface = new ethers.Interface([
  "function list(address,uint256,uint128,uint16,uint8,uint32,uint32,uint16)",
  "function mint(address,string)",
  "function approve(address,uint256)",
  "function checkoutWithAuths(uint256,uint64,(uint8,bytes32,bytes32)[])",
  "function executeBatch(address[],bytes[])",
  "function revokeSession(address,uint256)",
  "function transfer(address,uint256)",
]);
const nameOf = (data) => {
  try {
    return iface.parseTransaction({ data }).name;
  } catch {
    return data ? data.slice(0, 10) : "send";
  }
};

/** Installs an EIP-1193/6963 wallet for `role`. opts.signDelay / opts.txDelay: ms to wait before answering. */
export async function installWallet(page, role, opts = {}) {
  const w = wallets[role];
  const address = w.address;
  const state = { authorized: false, chain: "0x" + DEP.chainId.toString(16), txs: [], signed: 0, onSign: null, onTx: null };
  await page.exposeFunction("__laybyWallet", async (json) => {
    const { method, params = [] } = JSON.parse(json);
    try {
      return JSON.stringify({ result: await handle(method, params) });
    } catch (e) {
      return JSON.stringify({ error: { code: Number.isInteger(e.code) ? e.code : -32603, message: e.shortMessage || e.message || String(e) } });
    }
  });
  async function handle(method, params) {
    switch (method) {
      case "eth_requestAccounts":
        state.authorized = true;
        return [address];
      case "eth_accounts":
        return state.authorized ? [address] : [];
      case "eth_chainId":
        return state.chain;
      case "net_version":
        return String(DEP.chainId);
      case "wallet_requestPermissions":
        state.authorized = true;
        return [{ parentCapability: "eth_accounts" }];
      case "wallet_getPermissions":
        return state.authorized ? [{ parentCapability: "eth_accounts" }] : [];
      case "wallet_switchEthereumChain":
      case "wallet_addEthereumChain":
        return null;
      case "eth_sendTransaction": {
        const t = params[0];
        if (opts.txDelay) await sleep(opts.txDelay);
        const req = { to: t.to, data: t.data, value: t.value ? BigInt(t.value) : 0n, chainId: DEP.chainId };
        if (t.gas) req.gasLimit = BigInt(t.gas);
        const tx = await w.sendTransaction(req);
        const rec = { what: nameOf(t.data), hash: tx.hash, at: Date.now() };
        state.txs.push(rec);
        state.onTx?.(rec);
        return tx.hash;
      }
      case "eth_signTypedData_v4": {
        const [, data] = params;
        state.onSign?.(state.signed + 1);
        if (opts.signDelay) await sleep(opts.signDelay);
        const td = typeof data === "string" ? JSON.parse(data) : data;
        const types = { ...td.types };
        delete types.EIP712Domain;
        state.signed++;
        return w.signTypedData(td.domain, types, td.message);
      }
      case "personal_sign": {
        const [msg] = params;
        return w.signMessage(ethers.isHexString(msg) ? ethers.getBytes(msg) : msg);
      }
      default: {
        const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
        const j = await r.json();
        if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code });
        return j.result;
      }
    }
  }
  await page.addInitScript(
    ({ address, uuid }) => {
      const listeners = new Map();
      const emit = (ev, arg) => (listeners.get(ev) || []).forEach((f) => { try { f(arg); } catch {} });
      const provider = {
        async request({ method, params }) {
          const r = JSON.parse(await window.__laybyWallet(JSON.stringify({ method, params: params ?? [] })));
          if (r.error) {
            const e = new Error(r.error.message);
            e.code = r.error.code;
            throw e;
          }
          if (method === "eth_requestAccounts") emit("connect", { chainId: await provider.request({ method: "eth_chainId" }) });
          return r.result;
        },
        on(ev, f) { listeners.set(ev, [...(listeners.get(ev) || []), f]); return provider; },
        removeListener(ev, f) { listeners.set(ev, (listeners.get(ev) || []).filter((x) => x !== f)); return provider; },
        off(ev, f) { return provider.removeListener(ev, f); },
      };
      Object.defineProperty(window, "ethereum", { value: provider, configurable: true, writable: false });
      const info = Object.freeze({
        uuid,
        name: "Browser wallet",
        rdns: "info.qday.layby.demo",
        icon: "data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#1f7a6d"/></svg>'),
      });
      const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
      window.addEventListener("eip6963:requestProvider", announce);
      announce();
    },
    { address, uuid: "6e2e0000-0000-4000-8000-" + address.slice(2, 14).toLowerCase() },
  );
  return { address, state };
}

// ---------------------------------------------------------------- visible cursor (headless video has none)
const CURSOR = () => {
  const mk = () => {
    if (document.getElementById("__demo_cursor")) return;
    const c = document.createElement("div");
    c.id = "__demo_cursor";
    c.innerHTML =
      '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2.5l15 9.2-6.6 1.4 3.9 7.3-2.8 1.5-3.9-7.4-5.1 4.4z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: "fixed", left: "0", top: "0", width: "26px", height: "26px", pointerEvents: "none", zIndex: "2147483647", transform: `translate(${window.__cx ?? -50}px, ${window.__cy ?? -50}px)`, transition: "none" });
    document.documentElement.appendChild(c);
    const ring = document.createElement("div");
    ring.id = "__demo_click";
    Object.assign(ring.style, { position: "fixed", left: "0", top: "0", width: "34px", height: "34px", marginLeft: "-17px", marginTop: "-17px", borderRadius: "50%", border: "3px solid rgba(31,122,109,.75)", pointerEvents: "none", zIndex: "2147483646", opacity: "0", transform: "scale(.4)" });
    document.documentElement.appendChild(ring);
  };
  window.addEventListener("mousemove", (e) => {
    window.__cx = e.clientX;
    window.__cy = e.clientY;
    mk();
    const c = document.getElementById("__demo_cursor");
    c.style.transform = `translate(${e.clientX - 3}px, ${e.clientY - 2}px)`;
  }, true);
  window.addEventListener("mousedown", (e) => {
    mk();
    const r = document.getElementById("__demo_click");
    r.style.left = e.clientX + "px";
    r.style.top = e.clientY + "px";
    r.animate([{ opacity: 0.9, transform: "scale(.4)" }, { opacity: 0, transform: "scale(1.3)" }], { duration: 450, easing: "ease-out" });
  }, true);
  document.addEventListener("DOMContentLoaded", mk);
};

// ---------------------------------------------------------------- clip recording
export class Clip {
  constructor(name) {
    this.name = name;
    this.segments = [];
    this.notes = [];
  }
  /** A new recorded segment (own context). `fn(seg)` drives it; seg.mark(label) notes a timestamp. */
  async segment(browser, label, setup, fn, { theme = "light" } = {}) {
    const dir = path.join(RAW, `${this.name}-${this.segments.length + 1}`);
    rmSync(dir, { recursive: true, force: true });
    const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, colorScheme: theme, recordVideo: { dir, size: { width: W, height: H } } });
    await context.addInitScript(({ theme }) => {
      try { if (!localStorage.getItem("layby.theme")) localStorage.setItem("layby.theme", theme); } catch {}
    }, { theme });
    await context.addInitScript(CURSOR);
    const page = await context.newPage();
    const t0 = Date.now();
    const seg = { label, page, context, t0, start: 0, end: null, marks: [], errors: [], mouse: { x: W / 2, y: H / 2 } };
    page.on("pageerror", (e) => seg.errors.push(String(e).slice(0, 300)));
    page.on("console", (m) => m.type() === "error" && seg.errors.push(m.text().slice(0, 300)));
    seg.mark = (what, extra = {}) => seg.marks.push({ t: Date.now() - t0, what, ...extra });
    seg.begin = () => (seg.start = Date.now() - t0); // footage before this is cut
    seg.stop = () => (seg.end = Date.now() - t0); // footage after this is cut
    if (setup) await setup(seg);
    await fn(seg);
    if (seg.end == null) seg.stop();
    const video = page.video();
    await context.close();
    seg.raw = await video.path();
    writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ label, t0, start: seg.start, end: seg.end, marks: seg.marks, errors: seg.errors, raw: seg.raw }, null, 1));
    this.segments.push(seg);
    console.log(`[${this.name}] segment ${label}: ${(seg.end - seg.start) / 1000}s, errors ${seg.errors.length}`);
    return seg;
  }
  /** Trim + concatenate segments into brand/demo/footage/<name>.webm; returns log entry. */
  finish(extra = {}) {
    const out = path.join(OUT, `${this.name}.webm`);
    const parts = [];
    let offset = 0;
    const moments = [];
    const segInfo = [];
    for (const [i, s] of this.segments.entries()) {
      const p = path.join(RAW, `${this.name}-part${i}.webm`);
      const dur = (s.end - s.start) / 1000;
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", (s.start / 1000).toFixed(3), "-i", s.raw, "-t", dur.toFixed(3), "-an", "-r", "25", "-c:v", "libvpx-vp9", "-crf", "18", "-b:v", "0", "-deadline", "realtime", "-cpu-used", "5", "-row-mt", "1", p]);
      parts.push(p);
      const real = probe(p);
      for (const m of s.marks) if (m.t >= s.start - 50 && m.t <= s.end + 50) moments.push({ ...m, t: Math.max(0, Math.round(offset * 1000 + m.t - s.start)), segment: i + 1 });
      segInfo.push({ segment: i + 1, label: s.label, from_ms: Math.round(offset * 1000), duration_ms: Math.round(real * 1000), recorded_at: new Date(s.t0 + s.start).toISOString(), page_errors: s.errors });
      offset += real;
    }
    if (parts.length === 1) execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", parts[0], "-c", "copy", out]);
    else {
      const list = path.join(RAW, `${this.name}-list.txt`);
      writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"));
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", out]);
    }
    const entry = { file: `${this.name}.webm`, duration_ms: Math.round(probe(out) * 1000), resolution: `${W}x${H}`, segments: segInfo, moments, ...extra };
    writeLog(this.name, entry);
    console.log(`[${this.name}] -> ${out} ${entry.duration_ms}ms`);
    return entry;
  }
}
export function probe(file) {
  return Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString().trim());
}
export function writeLog(name, entry) {
  const f = path.join(OUT, "log.json");
  const log = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { site: SITE, explorer: EXPLORER, chainId: DEP.chainId, layby: DEP.layby, clips: {} };
  log.clips[name] = entry;
  const order = ["landing", "sell", "checkout", "collect", "dashboard", "account", "explorer", "docs"];
  log.clips = Object.fromEntries(Object.entries(log.clips).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)));
  writeFileSync(f, JSON.stringify(log, null, 2) + "\n");
}

// ---------------------------------------------------------------- smooth input
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export async function moveTo(seg, x, y, { ms = 700 } = {}) {
  // wall-clock driven, so a slow page.mouse.move round-trip doesn't stretch the motion
  const { page, mouse } = seg;
  const x0 = mouse.x, y0 = mouse.y;
  const t0 = Date.now();
  for (;;) {
    const t = Math.min(1, (Date.now() - t0) / ms);
    const e = ease(t);
    await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
    if (t >= 1) break;
    await page.waitForTimeout(12);
  }
  mouse.x = x;
  mouse.y = y;
}
/** Scroll the element into a comfortable place (smoothly), move the cursor to it, pause, click. */
export async function clickOn(seg, locator, { pause = 350, ms = 650, after = 300, position } = {}) {
  await locator.waitFor({ state: "visible", timeout: 60_000 });
  await ensureInView(seg, locator);
  const b = await locator.boundingBox();
  const x = position ? b.x + position.x : b.x + b.width / 2;
  const y = position ? b.y + position.y : b.y + b.height / 2;
  await moveTo(seg, x, y, { ms });
  await seg.page.waitForTimeout(pause);
  await seg.page.mouse.down();
  await seg.page.waitForTimeout(70);
  await seg.page.mouse.up();
  await seg.page.waitForTimeout(after);
}
export async function hoverOn(seg, locator, { ms = 650, pause = 400 } = {}) {
  await ensureInView(seg, locator);
  const b = await locator.boundingBox();
  await moveTo(seg, b.x + b.width / 2, b.y + b.height / 2, { ms });
  await seg.page.waitForTimeout(pause);
}
export async function ensureInView(seg, locator, { margin = 140 } = {}) {
  const b = await locator.boundingBox();
  if (!b) return;
  if (b.y < margin || b.y + b.height > H - margin) {
    const y = await seg.page.evaluate(() => window.scrollY);
    await scrollTo(seg, y + b.y - H * 0.4);
  }
}
/** Smooth page scroll to absolute y over `ms` (eased, rAF-driven). */
export async function scrollTo(seg, y, ms) {
  const from = await seg.page.evaluate(() => window.scrollY);
  const dist = Math.abs(y - from);
  const dur = ms ?? Math.min(2600, Math.max(600, dist * 1.1));
  await seg.page.evaluate(
    ({ y, dur }) =>
      new Promise((res) => {
        const html = document.documentElement;
        const prev = html.style.scrollBehavior;
        html.style.scrollBehavior = "auto";
        const y0 = window.scrollY;
        const max = html.scrollHeight - window.innerHeight;
        const y1 = Math.max(0, Math.min(max, y));
        const t0 = performance.now();
        const e = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
        const f = (now) => {
          const t = Math.min(1, (now - t0) / dur);
          window.scrollTo(0, y0 + (y1 - y0) * e(t));
          if (t < 1) requestAnimationFrame(f);
          else {
            html.style.scrollBehavior = prev;
            res();
          }
        };
        requestAnimationFrame(f);
      }),
    { y, dur },
  );
  await seg.page.waitForTimeout(150);
}
export async function scrollToEl(seg, locator, { at = 0.12, ms } = {}) {
  const b = await locator.boundingBox();
  const y = await seg.page.evaluate(() => window.scrollY);
  await scrollTo(seg, y + b.y - H * at, ms);
}
/** Drag with the mouse from (x0,y0) by dx in small steps. */
export async function drag(seg, x0, y0, dx, { ms = 900 } = {}) {
  await moveTo(seg, x0, y0, { ms: 600 });
  await seg.page.waitForTimeout(250);
  await seg.page.mouse.down();
  const t0 = Date.now();
  for (;;) {
    const t = Math.min(1, (Date.now() - t0) / ms);
    await seg.page.mouse.move(x0 + dx * ease(t), y0 + 2 * Math.sin(t * Math.PI));
    if (t >= 1) break;
    await seg.page.waitForTimeout(12);
  }
  await seg.page.mouse.up();
  seg.mouse.x = x0 + dx;
  seg.mouse.y = y0;
}

/** Connect through the app's own connect sheet (smooth clicks). */
export async function connectWallet(seg) {
  const { page } = seg;
  await clickOn(seg, page.getByRole("button", { name: "Connect wallet" }).first());
  await clickOn(seg, page.getByRole("button", { name: /Browser wallet/ }).first());
  await page.getByRole("button", { name: "Connect wallet" }).first().waitFor({ state: "detached", timeout: 20_000 });
}
/** Connect without recording noise: sets the wallet authorised and lets the app auto-reconnect, else clicks. */
export async function goConnected(seg, w, url) {
  const { page } = seg;
  await page.goto(SITE + url, { waitUntil: "networkidle" }).catch(() => {});
  const btn = page.getByRole("button", { name: "Connect wallet" }).first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await page.getByRole("button", { name: /Browser wallet/ }).first().click();
    await btn.waitFor({ state: "detached", timeout: 20_000 });
  }
}

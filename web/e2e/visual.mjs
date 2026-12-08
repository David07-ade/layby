// Visual and layout pass: every route at 1440, 1280, 414 and 375, demo and live read-only.
// Fails on console errors, horizontal overflow, overlapping text and (on phones) tap targets under 40 px.
// Also drags and wheels the carousels, and checks the Sell preview rail at 4 and 12 instalments.
// Usage: npx vite preview --port 4196 &  BASE=http://localhost:4196 node e2e/visual.mjs <outDir>
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE || "http://localhost:4173";
const out = process.argv[2] || "shots-v3";
const only = process.env.ONLY ? process.env.ONLY.split(",") : null;
mkdirSync(out, { recursive: true });

const ROUTES = [
  ["dashboard", "/?demo=1", "Your plans"],
  ["shop", "/shop?demo=1", "All items"],
  ["item", "/item/1?demo=1", "Your payments if you start now"],
  ["plan-active", "/plan/2?demo=1", "Kiln Studio"],
  ["plan-account", "/plan/3?demo=1", "Solidity cohort"],
  ["plan-foreclosed", "/plan/5?demo=1", "Harbour Nights"],
  ["sell", "/sell?demo=1", "Mint a demo pass"],
  ["account", "/account?demo=1", "Collector keys"],
  ["how", "/how?demo=1", "Paying from your wallet"],
  ["faq", "/faq?demo=1", "Questions and answers"],
  ["docs", "/docs?demo=1", "Developer docs"],
  ["spec", "/spec?demo=1", "Protocol spec"],
  ["notfound", "/nope?demo=1", "nothing at this address"],
  ["live-landing", "/?demo=0", "Pay for it in parts"],
  ["live-plan-1", "/plan/1?demo=0", "Paid off"],
  ["live-plan-2", "/plan/2?demo=0", "missed payment"],
  ["live-plan-3", "/plan/3?demo=0", "Paid off"],
];

// Text boxes that intersect each other. Skips hidden, transparent and screen-reader-only text.
const OVERLAPS = () => {
  const boxes = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const visible = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return false;
      if (cs.position === "fixed" || cs.position === "sticky") return false; // header, tab bar, toasts
      if (cs.clip === "rect(0px, 0px, 0px, 0px)" || (e.classList && e.classList.contains("sr-only"))) return false;
    }
    return true;
  };
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.textContent.trim()) continue;
    const el = n.parentElement;
    if (!el || !visible(el)) continue;
    const r = document.createRange();
    r.selectNodeContents(n);
    // clip each box by any ancestor that hides overflow (truncated names, carousels)
    let clip = { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 };
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
        const q = e.getBoundingClientRect();
        clip = { left: Math.max(clip.left, q.left), top: Math.max(clip.top, q.top), right: Math.min(clip.right, q.right), bottom: Math.min(clip.bottom, q.bottom) };
      }
    }
    for (const raw of r.getClientRects()) {
      const b = { left: Math.max(raw.left, clip.left), top: Math.max(raw.top, clip.top), right: Math.min(raw.right, clip.right), bottom: Math.min(raw.bottom, clip.bottom) };
      if (b.right - b.left > 2 && b.bottom - b.top > 2) boxes.push({ b, el, t: n.textContent.trim().slice(0, 30) });
    }
  }
  const hits = [];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].b, c = boxes[j].b;
      const w = Math.min(a.right, c.right) - Math.max(a.left, c.left);
      const h = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
      if (w > 2 && h > 3 && boxes[i].el !== boxes[j].el) hits.push(`"${boxes[i].t}" x "${boxes[j].t}"`);
    }
  return hits.slice(0, 8);
};

// Interactive elements smaller than 40 px in either direction (inline text links excepted).
const SMALL_TAPS = () => {
  const bad = [];
  for (const el of document.querySelectorAll("a[href], button, input, select, [role=tab], summary")) {
    const lab = el.tagName === "INPUT" && el.closest("label");
    const r = (lab || el).getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) continue; // skip link while hidden
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || el.closest("[aria-hidden=true]")) continue;
    if (cs.display === "inline" && el.tagName === "A") continue; // links inside running text
    if (el.classList.contains("term")) continue; // explained terms inside running text (tap opens a tooltip)
    if (r.height < 40 - 0.5 || r.width < 40 - 0.5) bad.push(`${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  return bad.slice(0, 10);
};

const browser = await chromium.launch();
let failures = 0;
const fail = (m) => {
  failures++;
  console.log("  FAIL " + m);
};

for (const width of [1440, 1280, 414, 375]) {
  const phone = width < 500;
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 820 : 900 }, reducedMotion: "reduce", hasTouch: false });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  for (const [name, path, expect] of ROUTES) {
    if (only && !only.includes(name)) continue;
    errors.length = 0;
    const live = name.startsWith("live");
    try {
      await page.goto(BASE + path, { waitUntil: "networkidle" });
    } catch {
      await page.waitForTimeout(2000);
      await page.goto(BASE + path, { waitUntil: "networkidle" }); // one retry for a flaky network
    }
    try {
      await page.getByText(expect, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: live ? 45000 : 10000 });
    } catch {
      errors.push(`expected text not found: ${expect}`);
    }
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 500) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 40));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(live ? 2500 : 900);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const overlaps = await page.evaluate(OVERLAPS);
    const taps = phone ? await page.evaluate(SMALL_TAPS) : [];
    await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true });
    const bad = errors.length || overflow > 0 || overlaps.length || taps.length;
    console.log(`${bad ? "x" : "ok"} ${name} @${width}`);
    if (errors.length) fail(`console: ${errors.join(" | ").slice(0, 400)}`);
    if (overflow > 0) fail(`horizontal overflow ${overflow}px`);
    if (overlaps.length) fail(`overlap: ${overlaps.join("; ")}`);
    if (taps.length) fail(`small tap targets: ${taps.join("; ")}`);
  }

  // Sell preview rail with 4 and 12 instalments
  if (!only || only.includes("sell")) {
    await page.goto(BASE + "/sell?demo=1", { waitUntil: "networkidle" });
    for (const n of ["4", "12"]) {
      const f = page.getByLabel("Instalments");
      await f.fill(n);
      await page.waitForTimeout(400);
      const box = page.locator("form .rounded-md.bg-line\\/5").first();
      await box.scrollIntoViewIfNeeded();
      const overlaps = await page.evaluate(OVERLAPS);
      await box.screenshot({ path: `${out}/sell-preview-${n}-${width}.png` });
      console.log(`${overlaps.length ? "x" : "ok"} sell preview ${n} @${width}`);
      if (overlaps.length) fail(`sell preview ${n} overlap: ${overlaps.join("; ")}`);
    }
  }
  await ctx.close();
}

// Carousels: mouse drag, wheel, and no click after a drag (desktop, motion on)
if (!only || only.includes("carousel")) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const cur = (sec) => sec.locator("button[aria-current=true]").getAttribute("aria-label");
  for (const [name, path, label] of [
    ["landing steps", "/?demo=0", "How a plan works, step by step"],
    ["dashboard plans", "/?demo=1", "Your plans"],
    ["shop featured", "/shop?demo=1", "Featured items"],
  ]) {
    await page.goto(BASE + path, { waitUntil: "networkidle" });
    const sec = page.locator(`section[aria-label="${label}"]`);
    await sec.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    const vp = sec.locator(".grab").first();
    const b = await vp.boundingBox();
    const url0 = page.url();
    const before = await cur(sec);
    await page.mouse.move(b.x + b.width * 0.6, b.y + b.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(b.x + b.width * 0.6 - i * 40, b.y + b.height / 2);
    await page.mouse.up();
    await page.waitForTimeout(900);
    const afterDrag = await cur(sec);
    const stayed = page.url() === url0;
    // wheel back towards the start
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(-120, 0);
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(900);
    const afterWheel = await cur(sec);
    const ok = afterDrag !== before && stayed && afterWheel !== afterDrag;
    console.log(`${ok ? "ok" : "x"} carousel ${name}: ${before} -> drag ${afterDrag} -> wheel ${afterWheel}, url kept ${stayed}`);
    if (!ok) fail(`carousel ${name}`);
    // a plain click on a slide link still navigates
    const link = sec.locator("a[href]").first();
    if ((await link.count()) && name !== "landing steps") {
      await sec.locator("button[aria-label='Go to slide 1']").click();
      await page.waitForTimeout(500);
      await link.click();
      await page.waitForTimeout(500);
      const moved = page.url() !== url0;
      console.log(`${moved ? "ok" : "x"} carousel ${name}: click opens the slide link`);
      if (!moved) fail(`carousel ${name} click`);
    }
  }
  if (errors.length) fail(`carousel console: ${errors.join(" | ")}`);
  await ctx.close();
}

await browser.close();
console.log(failures ? `\n${failures} failure(s)` : "\nall clean");
process.exit(failures ? 1 : 0);

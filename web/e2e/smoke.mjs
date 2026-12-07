// Playwright smoke: every route at 1280 and 375, demo and live. Fails on console errors or horizontal scroll.
// Usage: npx vite preview --port 4173 &  node e2e/smoke.mjs [outDir] [mode: demo|live|both] [theme: light|dark]
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE || "http://localhost:4173";
const out = process.argv[2] || "shots";
const mode = process.argv[3] || "both";
const theme = process.argv[4] || "light";
mkdirSync(out, { recursive: true });

const DEMO = [
  ["landing-demo", "/?demo=0", "Pay for it in parts"],
  ["dashboard", "/?demo=1", "Your plans"],
  ["shop", "/shop?demo=1", "Shop"],
  ["item", "/item/1?demo=1", "Lagos Tech Fest"],
  ["plan-active", "/plan/2?demo=1", "Kiln Studio"],
  ["plan-account", "/plan/3?demo=1", "Solidity cohort"],
  ["plan-foreclosed", "/plan/5?demo=1", "Harbour Nights"],
  ["sell", "/sell?demo=1", "Mint a demo pass"],
  ["account", "/account?demo=1", "Collector keys"],
  ["notfound", "/nope?demo=1", "nothing at this address"],
];
const LIVE = [
  ["live-landing", "/?demo=0", "Recent plans on Aevum"],
  ["live-shop", "/shop", "Recently bought"],
  ["live-plan-1", "/plan/1", "Paid off"],
  ["live-plan-2", "/plan/2", "Ended after a missed payment"],
  ["live-plan-3", "/plan/3", "Paid off"],
];
const routes = mode === "demo" ? DEMO : mode === "live" ? LIVE : [...DEMO, ...LIVE];

const browser = await chromium.launch();
let failures = 0;
for (const width of [1280, 375]) {
  const ctx = await browser.newContext({ viewport: { width, height: width > 400 ? 860 : 780 }, colorScheme: theme, reducedMotion: "no-preference" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  for (const [name, path, expect] of routes) {
    errors.length = 0;
    await page.goto(BASE + path, { waitUntil: "networkidle" });
    try {
      await page.getByText(expect, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: name.startsWith("live") ? 45000 : 8000 });
    } catch {
      errors.push(`expected text not found: ${expect}`);
    }
    await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); });
    await page.waitForTimeout(name.startsWith("live") ? 2500 : 1300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 0) errors.push(`horizontal scroll: ${overflow}px`);
    await page.screenshot({ path: `${out}/${name}-${width}${theme === "dark" ? "-dark" : ""}.png`, fullPage: true });
    const ok = errors.length === 0;
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${width} ${name}${ok ? "" : "  " + errors.join(" | ")}`);
  }
  await ctx.close();
}
await browser.close();
console.log(failures ? `${failures} failing` : "all clean");
process.exit(failures ? 1 : 0);

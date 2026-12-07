// Demo-mode interaction checks: wallet checkout → success, smart-account checkout, cancel dialog, receive QR,
// tooltip, activity filter, dark theme. Usage: node e2e/flows.mjs [outDir]
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE || "http://localhost:4173";
const out = process.argv[2] || "shots";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
let fail = 0;
const check = async (name, fn) => {
  try {
    await fn();
    console.log("ok   " + name);
  } catch (e) {
    fail++;
    console.log("FAIL " + name + "  " + String(e).split("\n")[0]);
  }
};

for (const width of [1280, 375]) {
  const ctx = await browser.newContext({ viewport: { width, height: width > 400 ? 860 : 780 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  const shot = (n) => page.screenshot({ path: `${out}/flow-${n}-${width}.png` });

  await check(`${width} wallet checkout to success`, async () => {
    await page.goto(`${BASE}/item/1?demo=1`);
    await page.getByRole("button", { name: /Sign 4 payments/ }).click();
    await page.getByRole("button", { name: "Start signing" }).click();
    await page.getByText("Signature 2 of 4").waitFor({ timeout: 8000 });
    await page.waitForTimeout(300);
    await shot("signing");
    await page.getByText("Your plan has started").waitFor({ timeout: 15000 });
    await page.waitForTimeout(1600);
    await page.screenshot({ path: `${out}/flow-success-${width}.png`, fullPage: true });
  });

  await check(`${width} smart-account checkout`, async () => {
    // the demo account's tUSD8 is all committed to plan 3, so fund it first (in-app navigation keeps demo state)
    await page.goto(`${BASE}/item/9?demo=1`);
    await page.getByRole("radio", { name: /Smart account/ }).click();
    if (!(await page.getByRole("button", { name: "Start with smart account" }).isDisabled())) throw new Error("should be disabled while unfunded");
    await page.getByRole("link", { name: "Go to Account" }).click();
    await page.getByRole("button", { name: "Add tUSD8" }).click();
    await page.getByText("tUSD8 added to your smart account").first().waitFor({ timeout: 8000 });
    await page.getByRole("button", { name: "Add tQDAY" }).click();
    await page.getByText("tQDAY added for fees").first().waitFor({ timeout: 8000 });
    await page.screenshot({ path: `${out}/flow-account-funded-${width}.png`, fullPage: true });
    await page.goBack();
    await page.getByRole("radio", { name: /Smart account/ }).click();
    await page.getByRole("button", { name: "Start with smart account" }).click();
    await page.waitForTimeout(700);
    await shot("account-batch");
    await page.getByRole("button", { name: "Confirm in wallet" }).click();
    await page.getByText("Your plan has started").waitFor({ timeout: 15000 });
  });

  await check(`${width} cancel dialog shows refund maths`, async () => {
    await page.goto(`${BASE}/plan/2?demo=1`);
    await page.getByRole("button", { name: "Cancel plan" }).click();
    await page.getByText("Back to you").waitFor();
    await page.waitForTimeout(600);
    await shot("cancel-dialog");
    await page.getByRole("button", { name: /Cancel and refund/ }).click();
    await page.getByText("Plan cancelled").first().waitFor({ timeout: 10000 });
    await page.keyboard.press("Escape");
  });

  await check(`${width} receive QR`, async () => {
    await page.goto(`${BASE}/?demo=1`);
    await page.getByRole("button", { name: "Receive" }).click();
    await page.getByText("Receive tUSD8 or tQDAY").waitFor();
    await page.waitForTimeout(600);
    await shot("receive-qr");
    await page.keyboard.press("Escape");
  });

  await check(`${width} activity filter`, async () => {
    await page.goto(`${BASE}/?demo=1`);
    await page.getByRole("tab", { name: /Refunds/ }).click();
    await page.getByText(/refunded/).first().waitFor();
  });

  await check(`${width} tooltip`, async () => {
    await page.goto(`${BASE}/item/1?demo=1`);
    const tip = page.getByRole("button", { name: /restock fee/ });
    await tip.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600); // Radix closes tooltips on scroll; let layout settle first
    await tip.click();
    await page.getByRole("tooltip").waitFor();
    await shot("tooltip");
  });

  await check(`${width} dark theme`, async () => {
    await page.goto(`${BASE}/plan/3?demo=1`);
    await page.getByRole("button", { name: "Use dark theme" }).click();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/flow-dark-plan-${width}.png`, fullPage: true });
    await page.goto(`${BASE}/?demo=1`);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/flow-dark-dashboard-${width}.png`, fullPage: true });
    await page.goto(`${BASE}/?demo=0`);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${out}/flow-dark-landing-${width}.png` });
    await page.getByRole("button", { name: "Use light theme" }).click();
  });

  await check(`${width} no console errors`, async () => {
    if (errors.length) throw new Error(errors.join(" | "));
  });
  await ctx.close();
}
await browser.close();
console.log(fail ? `${fail} failing` : "all clean");
process.exit(fail ? 1 : 0);

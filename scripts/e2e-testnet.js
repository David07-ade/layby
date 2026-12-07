// End-to-end Track 1 run: mint a pass, list it, buyer checks out with pre-signed authorisations,
// then the collector collects each instalment as its window opens.
//
//   --mode auth       collect every instalment until PaidOff; NFT ends with the buyer.
//   --mode foreclose  buyer only holds the down payment + 1 instalment, so instalment 2 fails,
//                     and the plan is foreclosed after its grace ends (refund / restock recorded).
//
// Live:   node scripts/e2e-testnet.js --mode auth --network aevum
//         (or: MODE=auth npx hardhat run scripts/e2e-testnet.js --network aevum)
// Local:  MODE=auth npx hardhat run scripts/e2e-testnet.js --network hardhat
//         On chainId 31337 it deploys fresh contracts and time-travels instead of waiting.
//
// Keys come from .env (DEPLOYER_KEY = merchant + fee recipient, COLLECTOR_KEY = collector).
// A BUYER_KEY is created in .env if missing. Keys are never printed.
const fs = require("fs");
const path = require("path");

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}
const MODE = (arg("mode") || process.env.MODE || "auth").toLowerCase();
if (!["auth", "foreclose"].includes(MODE)) throw new Error(`Unknown mode "${MODE}" (use auth or foreclose)`);
if (arg("network") && !process.env.HARDHAT_NETWORK) process.env.HARDHAT_NETWORK = arg("network");

const hre = require("hardhat");
const { ethers, network } = hre;
const sign = require("../site/lib/sign.js");
const { deploy } = require("./deploy.js");

const ROOT = path.join(__dirname, "..");
const ENV = path.join(ROOT, ".env");
const EXPLORER = "https://explorer-test.qday.info";
const Status = ["None", "Listed", "Active", "PaidOff", "Foreclosed", "Cancelled", "Delisted"];

const PLAN = { price: 20_000000n, downBps: 2500, count: 3, interval: 60, grace: 60, restockBps: 1000 };
const BUYER_GAS = ethers.parseEther("0.2");
const POLL_MS = 3000;

// ---------------------------------------------------------------- helpers

function envKey(name, create) {
  let text = fs.existsSync(ENV) ? fs.readFileSync(ENV, "utf8") : "";
  const m = text.match(new RegExp(`^${name}=(\\S+)\\s*$`, "m"));
  if (m) return m[1];
  if (!create) return null;
  const key = ethers.Wallet.createRandom().privateKey;
  if (text && !text.endsWith("\n")) text += "\n";
  fs.writeFileSync(ENV, text + `${name}=${key}\n`);
  return key;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (v) => `${ethers.formatUnits(v, 6)} tUSD8`;

async function main() {
  const { chainId } = await ethers.provider.getNetwork();
  const local = chainId === 31337n;
  const steps = [];
  const link = (hash) => (local ? `\`${hash}\`` : `[${hash.slice(0, 10)}…](${EXPLORER}/tx/${hash})`);
  const addr = (a) => (local ? `\`${a}\`` : `[${a}](${EXPLORER}/address/${a})`);
  function step(text, hash) {
    const line = hash ? `${text}: ${link(hash)}` : text;
    steps.push(line);
    console.log(hash ? `${text}: ${local ? hash : `${EXPLORER}/tx/${hash}`}` : text);
  }
  async function send(label, txPromise) {
    const tx = await txPromise;
    const rc = await tx.wait();
    if (rc.status !== 1) throw new Error(`${label} failed`);
    step(label, tx.hash);
    return rc;
  }
  async function now() {
    return BigInt((await ethers.provider.getBlock("latest")).timestamp);
  }
  // Wait until the latest block's timestamp is >= t (local: time-travel).
  async function waitUntil(t) {
    if (local) {
      const n = await now();
      if (n < t) await network.provider.send("evm_increaseTime", [Number(t - n)]);
      await network.provider.send("evm_mine");
      return;
    }
    while ((await now()) < t) await sleep(POLL_MS);
  }

  // ------------------------------------------------------------ accounts
  let merchant, collector, d;
  if (local) {
    const signers = await ethers.getSigners();
    merchant = signers[0];
    collector = signers[1];
    d = await deploy(hre, { write: false, log: () => {} });
    step(`Deployed locally: Layby ${d.layby}, DemoPass ${d.demoPass}, MockUSD8 ${d.token}`);
  } else {
    const file = path.join(ROOT, "deployments", `${network.name}.json`);
    if (!fs.existsSync(file)) throw new Error(`No deployments/${network.name}.json; run scripts/deploy.js first`);
    d = JSON.parse(fs.readFileSync(file, "utf8"));
    if (BigInt(d.chainId) !== chainId) throw new Error("Deployment file is for a different chain");
    [merchant] = await ethers.getSigners();
    const ck = process.env.COLLECTOR_KEY || envKey("COLLECTOR_KEY", false);
    if (!ck) throw new Error("COLLECTOR_KEY missing; run node scripts/keys.js");
    collector = new ethers.Wallet(ck, ethers.provider);
  }
  const buyer = new ethers.Wallet(envKey("BUYER_KEY", true), ethers.provider);

  const layby = await ethers.getContractAt("Layby", d.layby, merchant);
  const pass = await ethers.getContractAt("DemoPass", d.demoPass, merchant);
  const token = await ethers.getContractAt("MockUSD8", d.token, merchant); // only ERC-20 + EIP-3009 calls are used

  step(`Mode: ${MODE} on ${network.name} (chainId ${chainId})`);
  step(`Merchant / fee recipient: ${addr(merchant.address)}; collector: ${addr(collector.address)}; buyer: ${addr(buyer.address)}`);

  // ------------------------------------------------------------ mint + list
  const tokenId = await pass.nextId();
  await send(`Mint Demo Pass #${tokenId} to merchant`, pass.mint(merchant.address, `ipfs://layby-demo-pass/${tokenId}`));
  if (!(await pass.isApprovedForAll(merchant.address, d.layby))) {
    await send("Merchant approves Layby for Demo Pass", pass.setApprovalForAll(d.layby, true));
  }
  const listRc = await send(
    `List pass #${tokenId}: price ${fmt(PLAN.price)}, 25% down, 3 instalments, every 60s, 60s grace, 10% restock`,
    layby.list(d.demoPass, tokenId, PLAN.price, PLAN.downBps, PLAN.count, PLAN.interval, PLAN.grace, PLAN.restockBps),
  );
  const id = listRc.logs.map((l) => { try { return layby.interface.parseLog(l); } catch { return null; } })
    .find((e) => e && e.name === "Listed").args.id;
  step(`Listing / plan id: ${id}`);

  // ------------------------------------------------------------ fund buyer
  const amounts = [];
  for (let k = 0; k <= PLAN.count; k++) amounts.push(await layby.amountOf(id, k));
  const target = MODE === "auth" ? PLAN.price : amounts[0] + amounts[1];

  const gasBal = await ethers.provider.getBalance(buyer.address);
  if (gasBal < BUYER_GAS) {
    await send(`Fund buyer with ${ethers.formatEther(BUYER_GAS - gasBal)} tQDAY for gas`,
      merchant.sendTransaction({ to: buyer.address, value: BUYER_GAS - gasBal }));
  }
  const bal = await token.balanceOf(buyer.address);
  if (bal < target) {
    await send(`Fund buyer with ${fmt(target - bal)} (target ${fmt(target)})`, token.transfer(buyer.address, target - bal));
  } else if (bal > target) {
    // leftovers from an earlier run would break the foreclose scenario
    await send(`Return buyer's leftover ${fmt(bal - target)} to merchant`, token.connect(buyer).transfer(merchant.address, bal - target));
  }

  // ------------------------------------------------------------ checkout
  const start = await now();
  const sigs = await sign.signAuths(ethers, {
    token: token.connect(buyer), buyer, layby, id, start,
    onProgress: (i, n) => console.log(`  signing authorisation ${i} of ${n}`),
  });
  step(`Buyer signed ${sigs.length} authorisations (down payment + ${PLAN.count} instalments)`);
  await send(`Checkout with authorisations, down payment ${fmt(amounts[0])}`,
    layby.connect(buyer).checkoutWithAuths(id, start, sigs));

  // ------------------------------------------------------------ collect loop
  const c = layby.connect(collector);
  for (;;) {
    const st = Number(await layby.status(id));
    if (st !== 2) break;
    const nd = await layby.nextDue(id);
    await waitUntil(nd.validAfter + 1n);

    let paid = false;
    while (!paid) {
      try {
        await c.collect.staticCall(id);
        await send(`Collect instalment ${nd.k} of ${PLAN.count} (${fmt(nd.amount)})`, c.collect(id));
        paid = true;
      } catch (e) {
        if ((await now()) + 1n >= nd.validBefore) {
          step(`Collect instalment ${nd.k} failed (${(e.shortMessage || e.message).split("\n")[0]}); its window closed`);
          break;
        }
        if (local) {
          // locally nothing changes by waiting: treat as a real failure and skip to the window's end
          step(`Collect instalment ${nd.k} reverted (${(e.shortMessage || e.message).split("\n")[0]}); waiting out the grace period`);
          await waitUntil(nd.validBefore);
          break;
        }
        await sleep(POLL_MS); // live: retry until the window closes
      }
    }
    if (!paid) {
      if (MODE !== "foreclose") throw new Error(`Instalment ${nd.k} could not be collected in auth mode`);
      await waitUntil(nd.validBefore);
      const rc = await send(`Foreclose plan ${id} (instalment ${nd.k} unpaid after grace)`, c.foreclose(id));
      const ev = rc.logs.map((l) => { try { return layby.interface.parseLog(l); } catch { return null; } })
        .find((e) => e && e.name === "Foreclosed");
      step(`Refund to buyer: ${fmt(ev.args.refund)}; restock fee to merchant: ${fmt(ev.args.restock)}`);
      break;
    }
  }

  // ------------------------------------------------------------ assertions
  const final = Status[Number(await layby.status(id))];
  const owner = await pass.ownerOf(tokenId);
  const p = await layby.plan(id);
  step(`Final status: ${final}; paid in: ${fmt(p.paid)}; pass #${tokenId} owner: ${addr(owner)}`);
  if (MODE === "auth") {
    if (final !== "PaidOff") throw new Error(`Expected PaidOff, got ${final}`);
    if (owner !== buyer.address) throw new Error("NFT did not reach the buyer");
    step("PASS: plan paid off and the pass belongs to the buyer");
  } else {
    if (final !== "Foreclosed") throw new Error(`Expected Foreclosed, got ${final}`);
    if (owner !== merchant.address) throw new Error("NFT did not return to the merchant");
    step("PASS: plan foreclosed, buyer refunded minus restock, pass back with the merchant");
  }

  // ------------------------------------------------------------ write log
  const dir = local ? path.join(ROOT, "deployments", "local") : path.join(ROOT, "deployments");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `e2e-${MODE}.md`);
  const md = [
    `# Layby e2e run: ${MODE} mode`,
    "",
    `Network ${network.name} (chainId ${chainId}), ${new Date().toISOString()}.`,
    `Layby ${addr(d.layby)}, DemoPass ${addr(d.demoPass)}, token ${addr(d.token)}.`,
    "",
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    "",
  ].join("\n");
  fs.writeFileSync(file, md);
  console.log(`Wrote ${path.relative(ROOT, file)}`);
}

main().catch((e) => {
  console.error(e.shortMessage || e.message);
  process.exitCode = 1;
});

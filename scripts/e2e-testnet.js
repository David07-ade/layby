// End-to-end Track 1 run: mint a pass, list it, buyer checks out with pre-signed authorisations,
// then the collector collects each instalment as its window opens.
//
//   --mode auth       collect every instalment until PaidOff; NFT ends with the buyer.
//   --mode foreclose  buyer only holds the down payment + 1 instalment, so instalment 2 fails,
//                     and the plan is foreclosed after its grace ends (refund / restock recorded).
//   --mode account    buyer is a LaybyAccount (ERC-4337) made through LaybyAccountFactory. In one
//                     executeBatch it approves Layby, checks out in pull mode and gives the collector
//                     a session key for payNext on this plan; the collector agent (collector/src)
//                     then pays each instalment with a session-key UserOp until PaidOff.
//                     Requires `accountFactory` (LaybyAccountFactory) in deployments/<network>.json
//                     and the real EntryPoint v0.7, so it runs on Aevum only (not on plain Hardhat).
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
if (!["auth", "foreclose", "account"].includes(MODE)) throw new Error(`Unknown mode "${MODE}" (use auth, foreclose or account)`);
if (arg("network") && !process.env.HARDHAT_NETWORK) process.env.HARDHAT_NETWORK = arg("network");

const hre = require("hardhat");
const { ethers, network } = hre;
const sign = require("../site/lib/sign.js");
const { deploy } = require("./deploy.js");
const { createChainClock } = require("../collector/src/clock.js");
const { gasFor, GAS_LIMIT } = require("../collector/src/act.js");
const { CLOSE_MARGIN_S } = require("../collector/src/decide.js");

const ROOT = path.join(__dirname, "..");
const ENV = path.join(ROOT, ".env");
const EXPLORER = "https://explorer-test.qday.info";
const Status = ["None", "Listed", "Active", "PaidOff", "Foreclosed", "Cancelled", "Delisted"];

// 2-minute instalments with a 2-minute grace, like the site's demo presets. Aevum makes a block
// about every second, so every window is seen many times over.
const PLAN = { price: BigInt(process.env.E2E_PRICE || "20000000"), downBps: 2500, count: 3, interval: 120, grace: 120, restockBps: 1000 };
const BUYER_GAS = ethers.parseEther("0.2");
const ACCOUNT_GAS = ethers.parseEther("0.5"); // the smart account pays its own UserOp gas
const ACCOUNT_TIMEOUT_S = 1800n; // give up on the account run this long after the last window
const POLL_MS = 3000;
const reason = (e) => (e.shortMessage || e.message).split("\n")[0];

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
  // Chain time. Live: the local clock minus its measured skew to the latest block (never the
  // local clock alone: this machine was measured ~68 s fast). Local Hardhat: the latest block.
  const clock = createChainClock(ethers.provider, {
    onSync: ({ skew, warn }) => console.log(`  clock skew (local − chain): ${skew} s${warn ? "  WARNING: local clock is off by more than 30 s; using chain time" : ""}`),
  });
  async function chainNow() {
    if (local) return now();
    return BigInt(await clock.now());
  }
  // Wait until the latest block's timestamp is >= t (local: time-travel). Blocks come ~1 s apart.
  async function waitUntil(t) {
    if (local) {
      const n = await now();
      if (n < t) await network.provider.send("evm_increaseTime", [Number(t - n)]);
      await network.provider.send("evm_mine");
      return;
    }
    let lastLog = 0;
    for (;;) {
      const b = await now();
      if (b >= t) return;
      if (Date.now() - lastLog > 30000) {
        console.log(`  waiting: latest block ${b}, target ${t}`);
        lastLog = Date.now();
      }
      await sleep(POLL_MS);
    }
  }
  if (!local) await clock.sync();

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
  const factoryAddr = d.accountFactory || d.laybyAccountFactory;
  if (MODE === "account" && !factoryAddr) {
    throw new Error(
      `Account mode requires LaybyAccountFactory in deployments/${local ? "<local>" : network.name}.json ` +
        "(key \"accountFactory\") and the real EntryPoint v0.7; deploy the factory first",
    );
  }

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
    `List pass #${tokenId}: price ${fmt(PLAN.price)}, 25% down, ${PLAN.count} instalments, every ${PLAN.interval}s, ${PLAN.grace}s grace, 10% restock`,
    layby.list(d.demoPass, tokenId, PLAN.price, PLAN.downBps, PLAN.count, PLAN.interval, PLAN.grace, PLAN.restockBps),
  );
  const id = listRc.logs.map((l) => { try { return layby.interface.parseLog(l); } catch { return null; } })
    .find((e) => e && e.name === "Listed").args.id;
  step(`Listing / plan id: ${id}`);

  // ------------------------------------------------------------ fund buyer
  const amounts = [];
  for (let k = 0; k <= PLAN.count; k++) amounts.push(await layby.amountOf(id, k));
  const target = MODE === "auth" ? PLAN.price : MODE === "account" ? 0n : amounts[0] + amounts[1];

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

  if (MODE === "account") {
    await runAccountMode({ d, id, tokenId, amounts, factoryAddr, merchant, collector, buyer, layby, pass, token, step, send, now, chainNow, addr, local });
    return writeLog();
  }

  // ------------------------------------------------------------ checkout
  // Chain time ≈ the timestamp the checkout tx will be mined at.
  const start = await chainNow();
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
    const label = `Collect instalment ${nd.k} of ${PLAN.count} (${fmt(nd.amount)})`;

    let paid = false;
    while (!paid) {
      await waitUntil(nd.validAfter + 1n);
      if ((await chainNow()) >= nd.validBefore - BigInt(CLOSE_MARGIN_S)) {
        step(`Collect instalment ${nd.k} not sent: its window is about to close`);
        break;
      }
      try {
        // estimateGas simulates (a revert costs nothing); limit = estimate × 1.3
        const gasLimit = await gasFor(c.collect, [id], GAS_LIMIT.collect);
        await send(label, c.collect(id, { gasLimit }));
        paid = true;
      } catch (e) {
        if ((await chainNow()) + BigInt(CLOSE_MARGIN_S) >= nd.validBefore) {
          step(`Collect instalment ${nd.k} failed (${reason(e)}); its window closed`);
          break;
        }
        if (local) {
          // locally nothing changes by waiting: treat as a real failure and skip to the window's end
          step(`Collect instalment ${nd.k} reverted (${reason(e)}); waiting out the grace period`);
          break;
        }
        console.log(`  collect ${nd.k} not accepted yet (${reason(e)}); retrying`);
        await sleep(POLL_MS); // live: retry until the window closes
      }
    }
    if (!paid) {
      if (MODE !== "foreclose") throw new Error(`Instalment ${nd.k} could not be collected in auth mode`);
      await waitUntil(nd.validBefore); // the latest block is at or past validBefore: foreclose is valid
      const fLabel = `Foreclose plan ${id} (instalment ${nd.k} unpaid after grace)`;
      const rc = await send(fLabel, c.foreclose(id, { gasLimit: await gasFor(c.foreclose, [id], GAS_LIMIT.foreclose) }));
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

  return writeLog();

  // ------------------------------------------------------------ write log
  function writeLog() {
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
}

// ---------------------------------------------------------------- account mode
// Buyer = LaybyAccount owned by the buyer EOA; the collector pays instalments via session-key UserOps.
async function runAccountMode(c) {
  const { d, id, tokenId, amounts, factoryAddr, merchant, collector, buyer, layby, pass, token, step, send, now, chainNow, addr } = c;
  const { makeContext, tick } = require("../collector/src/index.js");
  const os = require("os");

  if ((await ethers.provider.getCode(d.entryPoint)) === "0x") throw new Error("No EntryPoint v0.7 on this chain");
  const factory = await ethers.getContractAt("LaybyAccountFactory", factoryAddr, merchant);
  const salt = BigInt(tokenId); // a fresh account per run keeps the session state clean
  const accAddr = await factory.getFunction("getAddress")(buyer.address, salt);
  if ((await ethers.provider.getCode(accAddr)) === "0x") {
    await send(`Create LaybyAccount ${accAddr} for the buyer`, factory.createAccount(buyer.address, salt));
  }
  const account = await ethers.getContractAt("LaybyAccount", accAddr, buyer);
  step(`Buyer smart account: ${addr(accAddr)} (owner ${addr(buyer.address)})`);

  const gas = await ethers.provider.getBalance(accAddr);
  if (gas < ACCOUNT_GAS) {
    await send(`Fund account with ${ethers.formatEther(ACCOUNT_GAS - gas)} tQDAY for UserOp gas`,
      merchant.sendTransaction({ to: accAddr, value: ACCOUNT_GAS - gas }));
  }
  const bal = await token.balanceOf(accAddr);
  if (bal < PLAN.price) await send(`Fund account with ${fmt(PLAN.price - bal)}`, token.transfer(accAddr, PLAN.price - bal));

  const start = await chainNow();
  // Same session as the site's checkout: from the first instalment's window to the last one's end.
  const session = {
    target: d.layby,
    selector: layby.interface.getFunction("payNext").selector,
    planId: id,
    validAfter: Number(start) + PLAN.interval,
    validUntil: Number(start) + PLAN.count * PLAN.interval + PLAN.grace,
    usesLeft: PLAN.count,
  };
  // Approve on top of any allowance the account already has (other plans still need it).
  const allowance = await token.allowance(accAddr, d.layby);
  await send(
    `Account batch: approve Layby for ${fmt(PLAN.price)} more, checkout (down payment ${fmt(amounts[0])}), session key for the collector (payNext on plan ${id}, ${PLAN.count} uses)`,
    account.executeBatch(
      [d.token, d.layby, accAddr],
      [
        token.interface.encodeFunctionData("approve", [d.layby, allowance + PLAN.price]),
        layby.interface.encodeFunctionData("checkout", [id, start]),
        account.interface.encodeFunctionData("addSession", [collector.address, session]),
      ],
    ),
  );

  // Run the collector agent's own decision + action code on this one plan until it settles.
  const ctx = makeContext({
    wallet: collector,
    laybyAddr: d.layby,
    entryPointAddr: d.entryPoint,
    statePath: path.join(os.tmpdir(), `layby-e2e-account-${id}.json`),
    log: (l) => console.log("  collector:", JSON.stringify(l)),
  });
  const plan = { buyer: accAddr, mode: 1, start: Number(start) };
  const deadline = BigInt(session.validUntil) + ACCOUNT_TIMEOUT_S;
  while (Number(await layby.status(id)) === 2) {
    if ((await chainNow()) > deadline) throw new Error("Account plan did not settle in time");
    const [r] = await tick(ctx, { plans: new Map([[String(id), plan]]) }); // sends without waiting; receipts next tick
    if (r?.type === "userop" && r.tx) step(`Collector session-key UserOp pays instalment (handleOps)`, r.tx);
    if (r?.type === "foreclose" && r.tx) step(`Collector foreclosed plan ${id}`, r.tx);
    await sleep(POLL_MS);
  }

  const final = Status[Number(await layby.status(id))];
  const owner = await pass.ownerOf(tokenId);
  const p = await layby.plan(id);
  step(`Final status: ${final}; paid in: ${fmt(p.paid)}; pass #${tokenId} owner: ${addr(owner)}`);
  if (final !== "PaidOff") throw new Error(`Expected PaidOff, got ${final}`);
  if (owner !== accAddr) throw new Error("NFT did not reach the buyer's smart account");
  step("PASS: smart-account plan paid off by session-key UserOps; the pass belongs to the account");
}

main().catch((e) => {
  console.error(e.shortMessage || e.message);
  process.exitCode = 1;
});

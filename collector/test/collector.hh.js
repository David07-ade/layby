// Collector against real contracts on Hardhat (mocha). Not part of the node --test glob.
//   npx hardhat test collector/test/collector.hh.js                 (Auth mode collect + foreclose)
//   npm run test:fork -- collector/test/collector.hh.js             (+ session-key UserOps, real EntryPoint v0.7)
const { expect } = require("chai");
const fs = require("fs");
const os = require("os");
const path = require("path");
const hre = require("hardhat");
const { ethers } = hre;
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const { signAuths } = require("../../test/helpers/sign");
const { makeContext, tick } = require("../src/index.js");

const ENTRYPOINT = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
const Status = { Active: 2, PaidOff: 3, Foreclosed: 4 };
const P = { price: 1_000_000n, downBps: 2500, count: 3, interval: 3600, grace: 600, restockBps: 1000 };

async function setup() {
  const [owner, merchant, buyer, feeRec] = await ethers.getSigners();
  const fromBlock = await ethers.provider.getBlockNumber(); // on a fork, never scan Aevum's history
  const token = await (await ethers.getContractFactory("MockUSD8")).deploy();
  const nft = await (await ethers.getContractFactory("DemoPass")).deploy();
  const layby = await (await ethers.getContractFactory("Layby")).deploy(await token.getAddress(), feeRec.address, 100);
  const laybyAddr = await layby.getAddress();
  await layby.connect(owner).setNftAllowed(await nft.getAddress(), true);
  await nft.mint(merchant.address, "ipfs://pass");
  await nft.connect(merchant).setApprovalForAll(laybyAddr, true);
  await layby.connect(merchant).list(await nft.getAddress(), 1, P.price, P.downBps, P.count, P.interval, P.grace, P.restockBps);
  // collector: a plain Wallet (the collector signs session UserOps with its raw key)
  const wallet = ethers.Wallet.createRandom().connect(ethers.provider);
  await owner.sendTransaction({ to: wallet.address, value: ethers.parseEther("10") });
  return { owner, merchant, buyer, token, nft, layby, laybyAddr, wallet, fromBlock };
}

function ctxFor(env, extra = {}) {
  const lines = [];
  const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "layby-col-")), "state.json");
  const ctx = makeContext({
    wallet: env.wallet,
    laybyAddr: env.laybyAddr,
    entryPointAddr: ENTRYPOINT,
    deployBlock: env.fromBlock,
    statePath,
    log: (l) => lines.push(l),
    // chain time = latest block timestamp (Hardhat's own clock is not the chain's)
    now: async (p) => (await p.getBlock("latest")).timestamp,
    ...extra,
  });
  return { ctx, lines };
}

describe("collector: Auth mode on Hardhat", function () {
  this.timeout(120_000);

  it("collects every instalment as its window opens, then marks the plan settled", async () => {
    const env = await setup();
    const { buyer, token, layby } = env;
    await token.mint(buyer.address, P.price);
    const start = BigInt(await time.latest()) + 1n;
    await layby.connect(buyer).checkoutWithAuths(1, start, await signAuths(token, buyer, layby, 1, start));
    const { ctx, lines } = ctxFor(env);

    expect((await tick(ctx))[0].type).to.equal("wait"); // before the first window
    for (let k = 1; k <= P.count; k++) {
      const nd = await layby.nextDue(1);
      await time.increaseTo(nd.validAfter + 1n);
      const [r] = await tick(ctx);
      expect(r.type, JSON.stringify(lines)).to.equal("collect");
      expect(r.tx).to.match(/^0x/);
    }
    expect(await layby.status(1)).to.equal(Status.PaidOff);
    await tick(ctx);
    // each send is logged as sent, then confirmed as mined at the start of the next tick
    expect(lines.map((l) => `${l.action}:${l.status ?? ""}`)).to.deep.equal([
      "collect:sent", "collect:mined", "collect:sent", "collect:mined", "collect:sent", "collect:mined", "settled:",
    ]);
    expect(await tick(ctx)).to.deep.equal([]); // settled plans are skipped
  });

  it("logs a revert as a skip, retries in the window, and forecloses after grace", async () => {
    const env = await setup();
    const { buyer, token, layby } = env;
    const down = await layby.amountOf(1, 0);
    await token.mint(buyer.address, down); // only the down payment: instalment 1 will fail
    const start = BigInt(await time.latest()) + 1n;
    await layby.connect(buyer).checkoutWithAuths(1, start, await signAuths(token, buyer, layby, 1, start));
    const { ctx, lines } = ctxFor(env);

    const nd = await layby.nextDue(1);
    await time.increaseTo(nd.validAfter + 1n);
    let [r] = await tick(ctx);
    expect(r.type).to.equal("collect");
    expect(r.error).to.be.a("string");
    expect(lines[0], JSON.stringify(lines[0])).to.include({ id: "1", action: "collect", skipped: true });
    expect(await layby.status(1)).to.equal(Status.Active); // state unchanged

    await time.increase(60);
    [r] = await tick(ctx);
    expect(r.type).to.equal("collect"); // tried again
    expect(r.error).to.be.a("string");

    await time.increaseTo(nd.validBefore);
    [r] = await tick(ctx);
    expect(r.type, JSON.stringify(lines)).to.equal("foreclose");
    expect(r.tx).to.match(/^0x/);
    expect(await layby.status(1)).to.equal(Status.Foreclosed);
  });

  it("acts on chain time only: no collect inside the closing margin, foreclose at validBefore", async () => {
    const env = await setup();
    const { buyer, token, layby } = env;
    await token.mint(buyer.address, P.price);
    const start = BigInt(await time.latest()) + 1n;
    await layby.connect(buyer).checkoutWithAuths(1, start, await signAuths(token, buyer, layby, 1, start));
    const nd = await layby.nextDue(1);
    // a local clock far ahead of the chain changes nothing: the context only sees chain time
    const { ctx, lines } = ctxFor(env);
    await time.increaseTo(nd.validBefore - 3n); // inside CLOSE_MARGIN_S
    let [r] = await tick(ctx);
    expect(r).to.deep.include({ type: "wait", at: Number(nd.validBefore) });
    expect(lines).to.deep.equal([]); // nothing sent
    await time.increaseTo(nd.validBefore);
    [r] = await tick(ctx);
    expect(r.type).to.equal("foreclose");
    expect(await layby.status(1)).to.equal(Status.Foreclosed);
  });

  it("uses estimateGas × 1.3 for the gas limit", async () => {
    const env = await setup();
    const { buyer, token, layby } = env;
    await token.mint(buyer.address, P.price);
    const start = BigInt(await time.latest()) + 1n;
    await layby.connect(buyer).checkoutWithAuths(1, start, await signAuths(token, buyer, layby, 1, start));
    const nd = await layby.nextDue(1);
    await time.increaseTo(nd.validAfter + 1n);
    const { ctx } = ctxFor(env);
    const [r] = await tick(ctx);
    const tx = await ethers.provider.getTransaction(r.tx);
    const rc = await tx.wait();
    expect(tx.gasLimit > rc.gasUsed).to.equal(true);
    expect(tx.gasLimit < 305_000n).to.equal(true); // the estimate, not the fixed fallback
  });
});

const describeFork = process.env.FORK === "1" ? describe : describe.skip;

describeFork("collector: Pull mode with a LaybyAccount session (Aevum fork, real EntryPoint)", function () {
  this.timeout(600_000);

  async function accountPlan(env, sessionOver = {}) {
    const { owner, token, layby, laybyAddr, wallet } = env;
    const factory = await (await ethers.getContractFactory("LaybyAccountFactory")).deploy(ENTRYPOINT);
    const accAddr = await factory.getFunction("getAddress")(owner.address, 0n);
    await (await factory.createAccount(owner.address, 0n)).wait();
    const account = await ethers.getContractAt("LaybyAccount", accAddr);
    await owner.sendTransaction({ to: accAddr, value: ethers.parseEther("0.5") }); // pays its own UserOp gas
    await token.mint(accAddr, P.price);
    const start = BigInt(await time.latest()) + 1n;
    const tokenAddr = await token.getAddress();
    const session = {
      target: laybyAddr,
      selector: layby.interface.getFunction("payNext").selector,
      planId: 1n,
      validAfter: 0,
      validUntil: Number(start) + P.count * P.interval + P.grace,
      usesLeft: P.count,
      ...sessionOver,
    };
    await account.connect(owner).executeBatch(
      [tokenAddr, laybyAddr, accAddr],
      [
        token.interface.encodeFunctionData("approve", [laybyAddr, P.price]),
        layby.interface.encodeFunctionData("checkout", [1, start]),
        account.interface.encodeFunctionData("addSession", [wallet.address, session]),
      ],
    );
    return { account, accAddr };
  }

  it("pays each instalment through a session-key UserOp until PaidOff", async () => {
    const env = await setup();
    const { layby, nft, wallet } = env;
    const { accAddr } = await accountPlan(env);
    expect(await layby.status(1)).to.equal(Status.Active);
    const { ctx, lines } = ctxFor(env);
    const gasBefore = await ethers.provider.getBalance(wallet.address);

    for (let k = 1; k <= P.count; k++) {
      const nd = await layby.nextDue(1);
      await time.increaseTo(nd.validAfter + 1n);
      const [r] = await tick(ctx);
      expect(r.type, JSON.stringify(lines)).to.equal("userop");
      expect(r.tx, JSON.stringify(lines)).to.match(/^0x/);
    }
    expect(await layby.status(1)).to.equal(Status.PaidOff);
    expect(await nft.ownerOf(1)).to.equal(accAddr);
    // the collector's key only paid gas (and was refunded by the account as beneficiary)
    const gasAfter = await ethers.provider.getBalance(wallet.address);
    expect(gasBefore - gasAfter < ethers.parseEther("0.1")).to.equal(true);
  });

  it("two plans on one account, one collector key: pays both to PaidOff", async () => {
    const env = await setup();
    const { owner, merchant, token, nft, layby, laybyAddr, wallet } = env;
    await nft.mint(merchant.address, "ipfs://pass2");
    await layby.connect(merchant).list(await nft.getAddress(), 2, P.price, P.downBps, P.count, P.interval, P.grace, P.restockBps);
    const { account, accAddr } = await accountPlan(env); // plan 1 (approve price, checkout, session for plan 1)
    await token.mint(accAddr, P.price);
    const tokenAddr = await token.getAddress();
    const allowance = await token.allowance(accAddr, laybyAddr);
    const start = BigInt(await time.latest()) + 1n;
    await account.connect(owner).executeBatch(
      [tokenAddr, laybyAddr, accAddr],
      [
        token.interface.encodeFunctionData("approve", [laybyAddr, allowance + P.price]), // never shrink plan 1's allowance
        layby.interface.encodeFunctionData("checkout", [2, start]),
        account.interface.encodeFunctionData("addSession", [wallet.address, {
          target: laybyAddr, selector: layby.interface.getFunction("payNext").selector, planId: 2n,
          validAfter: 0, validUntil: Number(start) + P.count * P.interval + P.grace, usesLeft: P.count,
        }]),
      ],
    );
    const { ctx, lines } = ctxFor(env);
    for (let k = 1; k <= P.count; k++) {
      const nd2 = await layby.nextDue(2);
      await time.increaseTo(nd2.validAfter + 1n); // plan 2 started later, so plan 1 is due too
      for (let i = 0; i < 3 && ((await layby.plan(1)).paidCount < BigInt(k) || (await layby.plan(2)).paidCount < BigInt(k)); i++) {
        await tick(ctx);
      }
    }
    await tick(ctx);
    expect(await layby.status(1), JSON.stringify(lines)).to.equal(Status.PaidOff);
    expect(await layby.status(2), JSON.stringify(lines)).to.equal(Status.PaidOff);
  });

  it("an account without a session for the collector is left alone, then foreclosed", async () => {
    const env = await setup();
    const { layby } = env;
    await accountPlan(env, { planId: 99n }); // session for another plan
    const { ctx } = ctxFor(env);
    const nd = await layby.nextDue(1);
    await time.increaseTo(nd.validAfter + 1n);
    let [r] = await tick(ctx);
    expect(r).to.include({ type: "wait", at: Number(nd.validBefore) });
    await time.increaseTo(nd.validBefore);
    [r] = await tick(ctx);
    expect(r.type).to.equal("foreclose");
    expect(await layby.status(1)).to.equal(Status.Foreclosed);
  });
});

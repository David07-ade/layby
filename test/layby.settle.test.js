const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const { signAuths } = require("./helpers/sign");

const DAY = 86400;
const Status = { None: 0, Listed: 1, Active: 2, PaidOff: 3, Foreclosed: 4, Cancelled: 5, Delisted: 6 };
const Mode = { Auth: 0, Pull: 1 };

describe("Layby: pull mode, catch-up payments, foreclose and cancel", () => {
  let token, nft, layby, laybyAddr, merchant, buyer, other, feeRec, collector;
  const PRICE = 1_000_000n;
  const COUNT = 3;
  const INTERVAL = 7 * DAY;
  const GRACE = 2 * DAY;
  const START_BAL = 10_000_000n;

  beforeEach(async () => {
    [, merchant, buyer, other, feeRec, collector] = await ethers.getSigners();
    token = await (await ethers.getContractFactory("MockUSD8")).deploy();
    nft = await (await ethers.getContractFactory("DemoPass")).deploy();
    layby = await (await ethers.getContractFactory("Layby")).deploy(await token.getAddress(), feeRec.address, 100);
    laybyAddr = await layby.getAddress();
    await layby.setNftAllowed(await nft.getAddress(), true);
    await token.mint(buyer.address, START_BAL);
    await token.mint(other.address, START_BAL);
    await nft.mint(merchant.address, "ipfs://pass");
    await nft.connect(merchant).setApprovalForAll(laybyAddr, true);
  });

  async function list(over = {}) {
    const a = { price: PRICE, downBps: 2500, count: COUNT, interval: INTERVAL, grace: GRACE, restockBps: 1000, ...over };
    await (await layby.connect(merchant).list(await nft.getAddress(), 1, a.price, a.downBps, a.count, a.interval, a.grace, a.restockBps)).wait();
    return await layby.listingCount();
  }
  async function now() { return BigInt(await time.latest()); }
  async function authCheckout(id) {
    const start = (await now()) + 1n;
    const sigs = await signAuths(token, buyer, layby, id, start);
    await layby.connect(buyer).checkoutWithAuths(id, start, sigs);
    return start;
  }
  async function pullCheckout(id, signer = buyer) {
    await token.connect(signer).approve(laybyAddr, ethers.MaxUint256);
    const start = (await now()) + 1n;
    const tx = await layby.connect(signer).checkout(id, start);
    return { tx, start };
  }
  const at = (start, k, off = 1n) => start + BigInt(k * INTERVAL) + off;
  async function goTo(t) { if (t > (await now())) await time.increaseTo(t); }

  it("pull checkout + payNext x count pays off", async () => {
    const id = await list();
    const { tx, start } = await pullCheckout(id);
    await expect(tx).to.emit(layby, "PlanStarted").withArgs(id, buyer.address, Mode.Pull, start);
    await expect(tx).to.emit(layby, "Paid").withArgs(id, 0, 250_000n, buyer.address);
    expect((await layby.plan(id)).mode).to.equal(Mode.Pull);
    // collect is auth-mode only
    await time.increaseTo(at(start, 1));
    await expect(layby.connect(collector).collect(id)).to.be.revertedWithCustomError(layby, "WrongStatus");
    for (let k = 1; k <= COUNT; k++) {
      await goTo(at(start, k));
      const nd = await layby.nextDue(id);
      expect(nd.k).to.equal(BigInt(k));
      expect(nd.amount).to.equal(await layby.amountOf(id, k));
      const p = layby.connect(buyer).payNext(id);
      await expect(p).to.emit(layby, "Paid").withArgs(id, k, nd.amount, buyer.address);
      if (k === COUNT) await expect(p).to.emit(layby, "PaidOff").withArgs(id);
    }
    expect(await layby.status(id)).to.equal(Status.PaidOff);
    expect(await nft.ownerOf(1)).to.equal(buyer.address);
    expect(await token.balanceOf(merchant.address)).to.equal(990_000n);
    expect(await token.balanceOf(feeRec.address)).to.equal(10_000n);
    expect(await token.balanceOf(laybyAddr)).to.equal(0n);
    const nd = await layby.nextDue(id);
    expect([nd.k, nd.amount, nd.validAfter, nd.validBefore]).to.deep.equal([0n, 0n, 0n, 0n]);
  });

  it("payNext early is allowed", async () => {
    const id = await list();
    await pullCheckout(id);
    // pay everything straight away, well before any window opens
    for (let k = 1; k <= COUNT; k++) await layby.connect(buyer).payNext(id);
    expect(await layby.status(id)).to.equal(Status.PaidOff);
    expect(await nft.ownerOf(1)).to.equal(buyer.address);
  });

  it("payNext inside grace after missed auth", async () => {
    const id = await list();
    const start = await authCheckout(id);
    // collector missed most of window 1; buyer catches up near the end of grace
    await time.increaseTo(at(start, 1, BigInt(GRACE) - 10n));
    await token.connect(buyer).approve(laybyAddr, ethers.MaxUint256);
    await expect(layby.connect(buyer).payNext(id)).to.emit(layby, "Paid").withArgs(id, 1, 250_000n, buyer.address);
    expect((await layby.plan(id)).paidCount).to.equal(1n);
    expect((await layby.sigOf(id, 1)).r).to.equal(ethers.ZeroHash); // used-up slot cleared
    // collector resumes with the next stored authorisation
    await expect(layby.connect(collector).collect(id)).to.be.revertedWithCustomError(layby, "NotDue");
    await time.increaseTo(at(start, 2));
    await expect(layby.connect(collector).collect(id)).to.emit(layby, "Paid").withArgs(id, 2, 250_000n, collector.address);
    // anyone may pay on the buyer's behalf
    await token.connect(other).approve(laybyAddr, ethers.MaxUint256);
    await expect(layby.connect(other).payNext(id)).to.emit(layby, "PaidOff").withArgs(id);
    expect(await nft.ownerOf(1)).to.equal(buyer.address);
  });

  it("payNext after grace end reverts", async () => {
    const id = await list();
    const { start } = await pullCheckout(id);
    await time.increaseTo(at(start, 1, BigInt(GRACE)));
    await expect(layby.connect(buyer).payNext(id)).to.be.revertedWithCustomError(layby, "WindowClosed");
  });

  it("foreclose before grace end reverts", async () => {
    const id = await list();
    const { start } = await pullCheckout(id);
    await expect(layby.connect(other).foreclose(id)).to.be.revertedWithCustomError(layby, "NotDue");
    await time.setNextBlockTimestamp(at(start, 1, BigInt(GRACE) - 1n)); // last second of grace
    await expect(layby.connect(other).foreclose(id)).to.be.revertedWithCustomError(layby, "NotDue");
  });

  it("foreclose refunds paid minus 10% restock, NFT back to merchant", async () => {
    const id = await list();
    const { start } = await pullCheckout(id);
    await time.increaseTo(at(start, 1));
    await layby.connect(buyer).payNext(id); // paid 500_000
    await time.setNextBlockTimestamp(at(start, 2, BigInt(GRACE) - 1n) + 1n); // == validBefore of k=2
    await expect(layby.connect(other).foreclose(id)).to.emit(layby, "Foreclosed").withArgs(id, 400_000n, 100_000n);
    expect(await layby.status(id)).to.equal(Status.Foreclosed);
    expect(await nft.ownerOf(1)).to.equal(merchant.address);
    expect(await token.balanceOf(merchant.address)).to.equal(100_000n);
    expect(await token.balanceOf(feeRec.address)).to.equal(0n);
    expect(await token.balanceOf(buyer.address)).to.equal(START_BAL - 100_000n);
    expect(await token.balanceOf(laybyAddr)).to.equal(0n);
  });

  it("restock never exceeds paid", async () => {
    const id = await list({ downBps: 0, restockBps: 2000 });
    const { start } = await pullCheckout(id);
    expect((await layby.plan(id)).paid).to.equal(0n);
    await time.increaseTo(at(start, 1, BigInt(GRACE)));
    await expect(layby.foreclose(id)).to.emit(layby, "Foreclosed").withArgs(id, 0n, 0n);
    expect(await nft.ownerOf(1)).to.equal(merchant.address);
    expect(await token.balanceOf(buyer.address)).to.equal(START_BAL);

    // paid below the restock fee: merchant keeps only what was paid
    await nft.connect(merchant).setApprovalForAll(laybyAddr, true);
    const id2 = await list({ downBps: 500, restockBps: 2000 }); // down 50_000 < restock 200_000
    const r = await pullCheckout(id2);
    await time.increaseTo(at(r.start, 1, BigInt(GRACE)));
    await expect(layby.foreclose(id2)).to.emit(layby, "Foreclosed").withArgs(id2, 0n, 50_000n);
  });

  it("cancel by buyer settles like foreclose", async () => {
    const id = await list();
    const start = await authCheckout(id);
    await time.increaseTo(at(start, 1));
    await layby.connect(collector).collect(id); // paid 500_000
    await expect(layby.connect(buyer).cancel(id)).to.emit(layby, "Cancelled").withArgs(id, 400_000n, 100_000n);
    expect(await layby.status(id)).to.equal(Status.Cancelled);
    expect(await nft.ownerOf(1)).to.equal(merchant.address);
    expect(await token.balanceOf(merchant.address)).to.equal(100_000n);
    expect(await token.balanceOf(buyer.address)).to.equal(START_BAL - 100_000n);
    expect(await token.balanceOf(laybyAddr)).to.equal(0n);
    expect((await layby.sigOf(id, 2)).r).to.equal(ethers.ZeroHash); // leftover authorisations cleared
  });

  it("cancel by stranger reverts", async () => {
    const id = await list();
    await authCheckout(id);
    await expect(layby.connect(other).cancel(id)).to.be.revertedWithCustomError(layby, "NotBuyer");
    await expect(layby.connect(merchant).cancel(id)).to.be.revertedWithCustomError(layby, "NotBuyer");
    expect(await layby.status(id)).to.equal(Status.Active);
  });

  it("collect with low balance reverts, state unchanged", async () => {
    const id = await list();
    const start = await authCheckout(id);
    const bal = await token.balanceOf(buyer.address);
    await token.connect(buyer).transfer(other.address, bal - 1n);
    const before = await layby.plan(id);
    const sigBefore = await layby.sigOf(id, 1);
    await time.increaseTo(at(start, 1));
    await expect(layby.connect(collector).collect(id)).to.be.reverted;
    expect(await layby.plan(id)).to.deep.equal(before);
    expect(await layby.sigOf(id, 1)).to.deep.equal(sigBefore);
    expect(await token.balanceOf(laybyAddr)).to.equal(250_000n);
    // topped up inside the window, the next attempt succeeds
    await token.connect(other).transfer(buyer.address, 1_000_000n);
    await expect(layby.connect(collector).collect(id)).to.emit(layby, "Paid").withArgs(id, 1, 250_000n, collector.address);
  });

  it("token-level cancelAuthorization leads to foreclose", async () => {
    const id = await list();
    const start = await authCheckout(id);
    const { chainId } = await ethers.provider.getNetwork();
    const domain = { name: await token.name(), version: "2", chainId, verifyingContract: await token.getAddress() };
    const nonce = await layby.nonceOf(id, 1);
    const c = ethers.Signature.from(await buyer.signTypedData(domain,
      { CancelAuthorization: [{ name: "authorizer", type: "address" }, { name: "nonce", type: "bytes32" }] },
      { authorizer: buyer.address, nonce }));
    await token.cancelAuthorization(buyer.address, nonce, c.v, c.r, c.s);
    await time.increaseTo(at(start, 1));
    await expect(layby.connect(collector).collect(id)).to.be.revertedWith("FiatTokenV2: authorization is used or canceled");
    await expect(layby.connect(other).foreclose(id)).to.be.revertedWithCustomError(layby, "NotDue");
    await time.increaseTo(at(start, 1, BigInt(GRACE)));
    await expect(layby.connect(other).foreclose(id)).to.emit(layby, "Foreclosed").withArgs(id, 150_000n, 100_000n);
    expect(await nft.ownerOf(1)).to.equal(merchant.address);
    expect(await token.balanceOf(buyer.address)).to.equal(START_BAL - 100_000n);
  });

  it("checkout reverts when the first instalment would already be due", async () => {
    const id = await list({ interval: 60, grace: 60 });
    await token.connect(buyer).approve(laybyAddr, ethers.MaxUint256);
    const T = (await now()) + 10n;
    const start = T - 120n; // within the 300s slack, but start + interval < now
    const sigs = await signAuths(token, buyer, layby, id, start);
    await time.setNextBlockTimestamp(T);
    await expect(layby.connect(buyer).checkoutWithAuths(id, start, sigs)).to.be.revertedWithCustomError(layby, "BadPlan");
    await time.setNextBlockTimestamp(T + 1n);
    await expect(layby.connect(buyer).checkout(id, start)).to.be.revertedWithCustomError(layby, "BadPlan");
    // exactly at the boundary (start + interval == now) is also rejected
    await time.setNextBlockTimestamp(T + 2n);
    await expect(layby.connect(buyer).checkout(id, T + 2n - 60n)).to.be.revertedWithCustomError(layby, "BadPlan");
    // one second later start is fine
    await time.setNextBlockTimestamp(T + 3n);
    await layby.connect(buyer).checkout(id, T + 3n - 59n);
    expect(await layby.status(id)).to.equal(Status.Active);
  });

  it("owner cannot renounce ownership", async () => {
    await expect(layby.renounceOwnership()).to.be.revertedWithCustomError(layby, "CannotRenounce");
    expect(await layby.owner()).to.not.equal(ethers.ZeroAddress);
  });

  it("no function works on a settled plan", async () => {
    const ids = [];
    // 1: paid off
    let id = await list();
    await pullCheckout(id);
    for (let k = 1; k <= COUNT; k++) await layby.connect(buyer).payNext(id);
    ids.push(id);
    // 2: foreclosed
    await nft.mint(merchant.address, "ipfs://2");
    await (await layby.connect(merchant).list(await nft.getAddress(), 2, PRICE, 2500, COUNT, INTERVAL, GRACE, 1000)).wait();
    id = await layby.listingCount();
    let r = await pullCheckout(id);
    await time.increaseTo(at(r.start, 1, BigInt(GRACE)));
    await layby.foreclose(id);
    ids.push(id);
    // 3: cancelled
    await nft.mint(merchant.address, "ipfs://3");
    await (await layby.connect(merchant).list(await nft.getAddress(), 3, PRICE, 2500, COUNT, INTERVAL, GRACE, 1000)).wait();
    id = await layby.listingCount();
    await pullCheckout(id);
    await layby.connect(buyer).cancel(id);
    ids.push(id);

    await time.increase(30 * DAY);
    for (const sid of ids) {
      const t = (await now()) + 1n;
      const E = "WrongStatus";
      await expect(layby.connect(collector).collect(sid)).to.be.revertedWithCustomError(layby, E);
      await expect(layby.connect(buyer).payNext(sid)).to.be.revertedWithCustomError(layby, E);
      await expect(layby.connect(other).foreclose(sid)).to.be.revertedWithCustomError(layby, E);
      await expect(layby.connect(buyer).cancel(sid)).to.be.revertedWithCustomError(layby, E);
      await expect(layby.connect(other).checkout(sid, t)).to.be.revertedWithCustomError(layby, E);
      await expect(layby.connect(other).checkoutWithAuths(sid, t, [])).to.be.revertedWithCustomError(layby, E);
      await expect(layby.connect(merchant).delist(sid)).to.be.revertedWithCustomError(layby, E);
      const nd = await layby.nextDue(sid);
      expect(nd.k).to.equal(0n);
    }
  });
});

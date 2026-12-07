const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const { signAuths } = require("./helpers/sign");

const DAY = 86400;
const Status = { None: 0, Listed: 1, Active: 2, PaidOff: 3, Foreclosed: 4, Cancelled: 5, Delisted: 6 };
const Mode = { Auth: 0, Pull: 1 };

describe("Layby: listings, authorised checkout, collect, payoff", () => {
  let token, nft, layby, laybyAddr, owner, merchant, buyer, other, feeRec, collector;
  const PRICE = 1_000_000n; // 1 tUSD8
  const DOWN_BPS = 2500;
  const COUNT = 3;
  const INTERVAL = 7 * DAY;
  const GRACE = 2 * DAY;
  const RESTOCK = 1000;

  beforeEach(async () => {
    [owner, merchant, buyer, other, feeRec, collector] = await ethers.getSigners();
    token = await (await ethers.getContractFactory("MockUSD8")).deploy();
    nft = await (await ethers.getContractFactory("DemoPass")).deploy();
    layby = await (await ethers.getContractFactory("Layby")).deploy(await token.getAddress(), feeRec.address, 100);
    laybyAddr = await layby.getAddress();
    await layby.connect(owner).setNftAllowed(await nft.getAddress(), true);
    await token.mint(buyer.address, 10_000_000n);
    await nft.mint(merchant.address, "ipfs://pass");
    await nft.connect(merchant).setApprovalForAll(laybyAddr, true);
  });

  async function listDefault(over = {}) {
    const a = { price: PRICE, downBps: DOWN_BPS, count: COUNT, interval: INTERVAL, grace: GRACE, restockBps: RESTOCK, ...over };
    const tx = await layby.connect(merchant).list(await nft.getAddress(), 1, a.price, a.downBps, a.count, a.interval, a.grace, a.restockBps);
    await tx.wait();
    return await layby.listingCount();
  }

  async function checkout(id, signer = buyer) {
    const start = BigInt(await time.latest()) + 1n;
    const sigs = await signAuths(token, signer, layby, id, start);
    const tx = await layby.connect(signer).checkoutWithAuths(id, start, sigs);
    return { tx, start, sigs };
  }

  it("constructor rejects a fee above 3%", async () => {
    const F = await ethers.getContractFactory("Layby");
    await expect(F.deploy(await token.getAddress(), feeRec.address, 301)).to.be.revertedWithCustomError(layby, "BadPlan");
    await F.deploy(await token.getAddress(), feeRec.address, 300);
  });

  it("list rejects an NFT contract that is not allowed", async () => {
    const rogue = await (await ethers.getContractFactory("DemoPass")).deploy();
    await rogue.mint(merchant.address, "ipfs://rogue");
    await rogue.connect(merchant).setApprovalForAll(laybyAddr, true);
    await expect(layby.connect(merchant).list(await rogue.getAddress(), 1, PRICE, DOWN_BPS, COUNT, INTERVAL, GRACE, RESTOCK))
      .to.be.revertedWithCustomError(layby, "NftNotAllowed");
    // the receiver hook refuses tokens from contracts that are not allowed
    await expect(rogue.connect(merchant)["safeTransferFrom(address,address,uint256)"](merchant.address, laybyAddr, 1))
      .to.be.reverted;
    expect(await rogue.ownerOf(1)).to.equal(merchant.address);
  });

  it("owner can allow and disallow", async () => {
    const n = await nft.getAddress();
    expect(await layby.owner()).to.equal(owner.address);
    expect(await layby.nftAllowed(n)).to.equal(true);
    await expect(layby.connect(owner).setNftAllowed(n, false)).to.emit(layby, "NftAllowed").withArgs(n, false);
    expect(await layby.nftAllowed(n)).to.equal(false);
    await expect(layby.connect(merchant).list(n, 1, PRICE, DOWN_BPS, COUNT, INTERVAL, GRACE, RESTOCK))
      .to.be.revertedWithCustomError(layby, "NftNotAllowed");
    await expect(layby.connect(owner).setNftAllowed(n, true)).to.emit(layby, "NftAllowed").withArgs(n, true);
    await layby.connect(merchant).list(n, 1, PRICE, DOWN_BPS, COUNT, INTERVAL, GRACE, RESTOCK);
    expect(await nft.ownerOf(1)).to.equal(laybyAddr);
  });

  it("a stray safeTransfer of an allowed NFT is refused too", async () => {
    const id = await nft.nextId();
    await nft.mint(merchant.address, "ipfs://stray");
    await expect(nft.connect(merchant)["safeTransferFrom(address,address,uint256)"](merchant.address, laybyAddr, id))
      .to.be.revertedWithCustomError(layby, "NftNotAllowed");
    expect(await nft.ownerOf(id)).to.equal(merchant.address);
  });

  it("stranger cannot allow", async () => {
    const rogue = await (await ethers.getContractFactory("DemoPass")).deploy();
    await expect(layby.connect(merchant).setNftAllowed(await rogue.getAddress(), true))
      .to.be.revertedWithCustomError(layby, "OwnableUnauthorizedAccount").withArgs(merchant.address);
    expect(await layby.nftAllowed(await rogue.getAddress())).to.equal(false);
  });

  it("list escrows the NFT and validates limits", async () => {
    const n = await nft.getAddress();
    const bad = [
      [PRICE, DOWN_BPS, 0, INTERVAL, GRACE, RESTOCK],        // count 0
      [PRICE, DOWN_BPS, 13, INTERVAL, GRACE, RESTOCK],       // count 13
      [PRICE, DOWN_BPS, COUNT, INTERVAL, INTERVAL + 1, RESTOCK], // grace > interval
      [PRICE, DOWN_BPS, COUNT, INTERVAL, 0, RESTOCK],        // grace 0
      [PRICE, DOWN_BPS, COUNT, 59, 59, RESTOCK],             // interval 59
      [PRICE, 10001, COUNT, INTERVAL, GRACE, RESTOCK],       // downBps 10001
      [PRICE, DOWN_BPS, COUNT, INTERVAL, GRACE, 2001],       // restockBps 2001
    ];
    for (const b of bad) {
      await expect(layby.connect(merchant).list(n, 1, ...b)).to.be.revertedWithCustomError(layby, "BadPlan");
    }
    await expect(layby.connect(merchant).list(n, 1, PRICE, DOWN_BPS, COUNT, 60, 60, 2000)).to.emit(layby, "Listed");
    const id = await layby.listingCount();
    expect(id).to.equal(1n);
    expect(await nft.ownerOf(1)).to.equal(laybyAddr);
    expect(await layby.status(id)).to.equal(Status.Listed);
    const l = await layby.listing(id);
    expect(l.merchant).to.equal(merchant.address);
    expect(l.tokenId).to.equal(1n);
    expect(l.price).to.equal(PRICE);
    expect(l.count).to.equal(COUNT);

    // delist: merchant only, returns the NFT
    await expect(layby.connect(other).delist(id)).to.be.revertedWithCustomError(layby, "NotMerchant");
    await layby.connect(merchant).delist(id);
    expect(await nft.ownerOf(1)).to.equal(merchant.address);
    expect(await layby.status(id)).to.equal(Status.Delisted);
    await expect(layby.connect(merchant).delist(id)).to.be.revertedWithCustomError(layby, "WrongStatus");
  });

  it("checkoutWithAuths takes the down payment and stores the plan", async () => {
    const id = await listDefault();
    const down = await layby.amountOf(id, 0);
    expect(down).to.equal(250_000n);
    const { tx, start } = await checkout(id);
    await expect(tx).to.emit(layby, "PlanStarted").withArgs(id, buyer.address, Mode.Auth, start);
    await expect(tx).to.emit(layby, "Paid").withArgs(id, 0, down, buyer.address);
    expect(await token.balanceOf(laybyAddr)).to.equal(down);
    expect(await layby.status(id)).to.equal(Status.Active);
    const p = await layby.plan(id);
    expect(p.buyer).to.equal(buyer.address);
    expect(p.mode).to.equal(Mode.Auth);
    expect(p.status).to.equal(Status.Active);
    expect(p.start).to.equal(start);
    expect(p.paidCount).to.equal(0n);
    expect(p.paid).to.equal(down);
    // cannot check out twice, cannot delist while active
    const again = await signAuths(token, other, layby, id, start);
    await expect(layby.connect(other).checkoutWithAuths(id, start, again)).to.be.revertedWithCustomError(layby, "WrongStatus");
    await expect(layby.connect(merchant).delist(id)).to.be.revertedWithCustomError(layby, "WrongStatus");
  });

  it("rejects a signature from another wallet", async () => {
    const id = await listDefault();
    const start = BigInt(await time.latest()) + 1n;
    const sigs = await signAuths(token, buyer, layby, id, start);
    // other submits the buyer's signatures
    await expect(layby.connect(other).checkoutWithAuths(id, start, sigs)).to.be.revertedWithCustomError(layby, "BadSignature");
    // one future signature swapped for another wallet's
    const otherSigs = await signAuths(token, other, layby, id, start);
    const mixed = [...sigs];
    mixed[COUNT] = otherSigs[COUNT];
    await expect(layby.connect(buyer).checkoutWithAuths(id, start, mixed)).to.be.revertedWithCustomError(layby, "BadSignature");
    // wrong number of signatures
    await expect(layby.connect(buyer).checkoutWithAuths(id, start, sigs.slice(0, COUNT))).to.be.revertedWithCustomError(layby, "BadPlan");
    expect(await layby.status(id)).to.equal(Status.Listed);
  });

  it("rejects start more than 300s from now", async () => {
    const id = await listDefault();
    // exactly 301s either side of the block time is rejected
    for (const d of [301n, -301n]) {
      const T = BigInt(await time.latest()) + 10n;
      const start = T + d;
      const sigs = await signAuths(token, buyer, layby, id, start);
      await time.setNextBlockTimestamp(T);
      await expect(layby.connect(buyer).checkoutWithAuths(id, start, sigs)).to.be.revertedWithCustomError(layby, "BadPlan");
    }
    // exactly 300s is accepted (both directions)
    for (const d of [300n, -300n]) {
      const T = BigInt(await time.latest()) + 10n;
      const start = T + d;
      await nft.mint(merchant.address, "ipfs://b");
      const tokenId = (await nft.nextId()) - 1n;
      await layby.connect(merchant).list(await nft.getAddress(), tokenId, PRICE, DOWN_BPS, COUNT, INTERVAL, GRACE, RESTOCK);
      const bid = await layby.listingCount();
      const sigs = await signAuths(token, buyer, layby, bid, start);
      await time.setNextBlockTimestamp(T);
      await layby.connect(buyer).checkoutWithAuths(bid, start, sigs);
      expect(await layby.status(bid)).to.equal(Status.Active);
    }
  });

  it("malformed signature gives BadSignature, not a token revert", async () => {
    const id = await listDefault();
    const start = BigInt(await time.latest()) + 1n;
    const sigs = await signAuths(token, buyer, layby, id, start);
    sigs[1] = { ...sigs[1], v: 0 };
    await expect(layby.connect(buyer).checkoutWithAuths(id, start, sigs)).to.be.revertedWithCustomError(layby, "BadSignature");
  });

  it("collect before window reverts", async () => {
    const id = await listDefault();
    const { start } = await checkout(id);
    await expect(layby.connect(collector).collect(id)).to.be.revertedWithCustomError(layby, "NotDue");
    await time.setNextBlockTimestamp(start + BigInt(INTERVAL)); // validAfter itself is not yet valid
    await expect(layby.connect(collector).collect(id)).to.be.revertedWithCustomError(layby, "NotDue");
  });

  it("collect after the window closes reverts", async () => {
    const id = await listDefault();
    const { start } = await checkout(id);
    await time.increaseTo(start + BigInt(INTERVAL + GRACE));
    await expect(layby.connect(collector).collect(id)).to.be.revertedWithCustomError(layby, "WindowClosed");
  });

  it("collect in window pays k and advances", async () => {
    const id = await listDefault();
    const { start } = await checkout(id);
    const a1 = await layby.amountOf(id, 1);
    expect(a1).to.equal(250_000n);
    await time.increaseTo(start + BigInt(INTERVAL) + 1n);
    await expect(layby.connect(collector).collect(id)).to.emit(layby, "Paid").withArgs(id, 1, a1, collector.address);
    const p = await layby.plan(id);
    expect(p.paidCount).to.equal(1n);
    expect(p.paid).to.equal(500_000n);
    expect(await token.balanceOf(laybyAddr)).to.equal(500_000n);
    expect(await token.balanceOf(merchant.address)).to.equal(0n); // escrowed until payoff
  });

  it("collect twice in one window only pays once", async () => {
    const id = await listDefault();
    const { start } = await checkout(id);
    await time.increaseTo(start + BigInt(INTERVAL) + 1n);
    await layby.connect(collector).collect(id);
    await expect(layby.connect(collector).collect(id)).to.be.revertedWithCustomError(layby, "NotDue");
    expect((await layby.plan(id)).paidCount).to.equal(1n);
    expect(await token.balanceOf(laybyAddr)).to.equal(500_000n);
  });

  it("last collect pays off: NFT to buyer, merchant gets price minus 1%, fee recipient 1%", async () => {
    const id = await listDefault();
    const { start } = await checkout(id);
    for (let k = 1; k <= COUNT; k++) {
      await time.increaseTo(start + BigInt(k * INTERVAL) + 1n);
      const tx = layby.connect(collector).collect(id);
      if (k < COUNT) await tx;
      else await expect(tx).to.emit(layby, "PaidOff").withArgs(id);
    }
    expect(await nft.ownerOf(1)).to.equal(buyer.address);
    expect(await token.balanceOf(merchant.address)).to.equal(990_000n);
    expect(await token.balanceOf(feeRec.address)).to.equal(10_000n);
    expect(await token.balanceOf(laybyAddr)).to.equal(0n);
    expect(await token.balanceOf(buyer.address)).to.equal(10_000_000n - PRICE);
    expect(await layby.status(id)).to.equal(Status.PaidOff);
    const p = await layby.plan(id);
    expect(p.paidCount).to.equal(BigInt(COUNT));
    expect(p.paid).to.equal(PRICE);
    await expect(layby.connect(collector).collect(id)).to.be.revertedWithCustomError(layby, "WrongStatus");
  });

  it("amounts sum to price for awkward prices", async () => {
    const id = await listDefault({ price: 1_000_001n, downBps: 2500, count: 3 });
    const a = [];
    for (let k = 0; k <= 3; k++) a.push(await layby.amountOf(id, k));
    expect(a[0]).to.equal(250_000n);
    expect(a[1]).to.equal(250_000n);
    expect(a[2]).to.equal(250_000n);
    expect(a[3]).to.equal(250_001n); // last one takes the dust
    expect(a.reduce((x, y) => x + y, 0n)).to.equal(1_000_001n);

    // and the windows / nonces follow the brief
    const start = 1_000_000n;
    const w0 = await layby.windowOf(id, 0, start);
    expect(w0[0]).to.equal(0n);
    expect(w0[1]).to.equal(start + 3600n);
    const w2 = await layby.windowOf(id, 2, start);
    expect(w2[0]).to.equal(start + 2n * BigInt(INTERVAL));
    expect(w2[1]).to.equal(start + 2n * BigInt(INTERVAL) + BigInt(GRACE));
    const { chainId } = await ethers.provider.getNetwork();
    const expected = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256", "address", "uint256", "uint8"], [chainId, laybyAddr, id, 2]));
    expect(await layby.nonceOf(id, 2)).to.equal(expected);
  });
});

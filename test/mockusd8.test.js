const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("MockUSD8 (EIP-3009)", () => {
  let token, owner, payer, payee, other, domain;
  const types = {
    ReceiveWithAuthorization: [
      { name: "from", type: "address" }, { name: "to", type: "address" },
      { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" },
      { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
    ],
  };
  const cancelTypes = {
    CancelAuthorization: [{ name: "authorizer", type: "address" }, { name: "nonce", type: "bytes32" }],
  };

  beforeEach(async () => {
    [owner, payer, payee, other] = await ethers.getSigners();
    token = await (await ethers.getContractFactory("MockUSD8")).deploy();
    await token.mint(payer.address, 1_000_000n);
    const { chainId } = await ethers.provider.getNetwork();
    domain = { name: "tUSD8", version: "2", chainId, verifyingContract: await token.getAddress() };
  });

  async function sign(msg) {
    const sig = ethers.Signature.from(await payer.signTypedData(domain, types, msg));
    return [sig.v, sig.r, sig.s];
  }
  async function msg(over = {}) {
    const now = await time.latest();
    return {
      from: payer.address, to: payee.address, value: 250_000n,
      validAfter: now - 10, validBefore: now + 1000, nonce: ethers.id("n1"), ...over,
    };
  }
  const args = (m, sig) => [m.from, m.to, m.value, m.validAfter, m.validBefore, m.nonce, ...sig];

  it("has 6 decimals and the tUSD8/2 domain separator", async () => {
    expect(await token.decimals()).to.equal(6n);
    expect(await token.DOMAIN_SEPARATOR()).to.equal(ethers.TypedDataEncoder.hashDomain(domain));
  });

  it("receiveWithAuthorization moves funds only to msg.sender == to", async () => {
    const m = await msg();
    const sig = await sign(m);
    await expect(token.connect(other).receiveWithAuthorization(...args(m, sig))).to.be.revertedWith(
      "FiatTokenV2: caller must be the payee");
    await expect(token.connect(payee).receiveWithAuthorization(...args(m, sig)))
      .to.emit(token, "AuthorizationUsed").withArgs(payer.address, m.nonce);
    expect(await token.balanceOf(payee.address)).to.equal(250_000n);
    expect(await token.authorizationState(payer.address, m.nonce)).to.equal(true);
  });

  it("rejects before validAfter and at/after validBefore", async () => {
    const now = await time.latest();
    const early = await msg({ validAfter: now + 100, validBefore: now + 200, nonce: ethers.id("e") });
    await expect(token.connect(payee).receiveWithAuthorization(...args(early, await sign(early))))
      .to.be.revertedWith("FiatTokenV2: authorization is not yet valid");
    const late = await msg({ validAfter: now - 100, validBefore: now + 50, nonce: ethers.id("l") });
    const lateSig = await sign(late);
    await time.increaseTo(late.validBefore);
    await expect(token.connect(payee).receiveWithAuthorization(...args(late, lateSig)))
      .to.be.revertedWith("FiatTokenV2: authorization is expired");
  });

  it("rejects reused nonce", async () => {
    const m = await msg();
    const sig = await sign(m);
    await token.connect(payee).receiveWithAuthorization(...args(m, sig));
    await expect(token.connect(payee).receiveWithAuthorization(...args(m, sig)))
      .to.be.revertedWith("FiatTokenV2: authorization is used or canceled");
  });

  it("rejects a bad signature", async () => {
    const m = await msg();
    const sig = ethers.Signature.from(await other.signTypedData(domain, types, m));
    await expect(token.connect(payee).receiveWithAuthorization(...args(m, [sig.v, sig.r, sig.s])))
      .to.be.revertedWith("FiatTokenV2: invalid signature");
  });

  it("cancelAuthorization blocks later use", async () => {
    const m = await msg();
    const sig = await sign(m);
    const c = ethers.Signature.from(
      await payer.signTypedData(domain, cancelTypes, { authorizer: payer.address, nonce: m.nonce }));
    await expect(token.cancelAuthorization(payer.address, m.nonce, c.v, c.r, c.s))
      .to.emit(token, "AuthorizationCanceled").withArgs(payer.address, m.nonce);
    await expect(token.connect(payee).receiveWithAuthorization(...args(m, sig)))
      .to.be.revertedWith("FiatTokenV2: authorization is used or canceled");
  });

  it("permit uses the same tUSD8/2 domain", async () => {
    const { chainId } = await ethers.provider.getNetwork();
    const permitTypes = { Permit: [
      { name: "owner", type: "address" }, { name: "spender", type: "address" },
      { name: "value", type: "uint256" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] };
    const deadline = (await time.latest()) + 1000;
    const p = { owner: payer.address, spender: other.address, value: 5n, nonce: 0n, deadline };
    const sig = ethers.Signature.from(await payer.signTypedData(domain, permitTypes, p));
    await token.permit(p.owner, p.spender, p.value, deadline, sig.v, sig.r, sig.s);
    expect(await token.allowance(payer.address, other.address)).to.equal(5n);
  });
});

describe("DemoPass", () => {
  it("mints ids from 1 with stored uri", async () => {
    const [a] = await ethers.getSigners();
    const nft = await (await ethers.getContractFactory("DemoPass")).deploy();
    await nft.mint(a.address, "ipfs://x");
    expect(await nft.ownerOf(1)).to.equal(a.address);
    expect(await nft.tokenURI(1)).to.equal("ipfs://x");
  });
});

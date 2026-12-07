const { expect } = require("chai");
const { ethers } = require("hardhat");

const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";
const ABI = [
  "function name() view returns (string)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
  "function cancelAuthorization(address authorizer, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
];
const RECEIVE_TYPES = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" }, { name: "to", type: "address" },
    { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
  ],
};
const CANCEL_TYPES = {
  CancelAuthorization: [{ name: "authorizer", type: "address" }, { name: "nonce", type: "bytes32" }],
};

const describeFork = process.env.FORK === "1" ? describe : describe.skip;

describeFork("real tUSD8 on Aevum fork (EIP-712 / EIP-3009)", function () {
  this.timeout(300_000);
  let token, domain, wallet, redeemer, redeemerAddr;

  beforeEach(async () => {
    token = new ethers.Contract(TUSD8, ABI, (await ethers.getSigners())[0]);
    domain = { name: await token.name(), version: "2", chainId: 44005, verifyingContract: TUSD8 };
    wallet = ethers.Wallet.createRandom();
    redeemer = await (await ethers.getContractFactory("AuthRedeemer")).deploy();
    redeemerAddr = await redeemer.getAddress();
  });

  async function signReceive(nonce) {
    const msg = { from: wallet.address, to: redeemerAddr, value: 0n, validAfter: 0n, validBefore: 2n ** 48n, nonce };
    const sig = ethers.Signature.from(await wallet.signTypedData(domain, RECEIVE_TYPES, msg));
    return [TUSD8, msg.from, msg.value, msg.validAfter, msg.validBefore, nonce, sig.v, sig.r, sig.s];
  }

  it("DOMAIN_SEPARATOR matches {name(), version 2, chainId 44005, token}", async () => {
    expect(await token.DOMAIN_SEPARATOR()).to.equal(ethers.TypedDataEncoder.hashDomain(domain));
  });

  it("value-0 ReceiveWithAuthorization redeemed by helper marks nonce used", async () => {
    const nonce = ethers.hexlify(ethers.randomBytes(32));
    expect(await token.authorizationState(wallet.address, nonce)).to.equal(false);
    await redeemer.redeem(...(await signReceive(nonce)));
    expect(await token.authorizationState(wallet.address, nonce)).to.equal(true);
    await expect(redeemer.redeem(...(await signReceive(nonce)))).to.be.reverted; // replay
  });

  it("cancelAuthorization by the wallet blocks a second nonce", async () => {
    const n1 = ethers.hexlify(ethers.randomBytes(32));
    const n2 = ethers.hexlify(ethers.randomBytes(32));
    await redeemer.redeem(...(await signReceive(n1)));
    const c = ethers.Signature.from(await wallet.signTypedData(domain, CANCEL_TYPES, { authorizer: wallet.address, nonce: n2 }));
    await token.cancelAuthorization(wallet.address, n2, c.v, c.r, c.s);
    expect(await token.authorizationState(wallet.address, n2)).to.equal(true);
    await expect(redeemer.redeem(...(await signReceive(n2)))).to.be.reverted;
  });
});

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const ENTRYPOINT = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
const EP_ABI = [
  "function handleOps((address sender,uint256 nonce,bytes initCode,bytes callData,bytes32 accountGasLimits,uint256 preVerificationGas,bytes32 gasFees,bytes paymasterAndData,bytes signature)[] ops, address beneficiary)",
  "function getUserOpHash((address sender,uint256 nonce,bytes initCode,bytes callData,bytes32 accountGasLimits,uint256 preVerificationGas,bytes32 gasFees,bytes paymasterAndData,bytes signature) op) view returns (bytes32)",
  "function getNonce(address sender, uint192 key) view returns (uint256)",
  "function depositTo(address account) payable",
  "function balanceOf(address account) view returns (uint256)",
  "error FailedOp(uint256 opIndex, string reason)",
];

const packUints = (hi, lo) => ethers.solidityPacked(["uint128", "uint128"], [hi, lo]);

function baseOp(sender, nonce, callData, initCode = "0x") {
  return {
    sender,
    nonce,
    initCode,
    callData,
    accountGasLimits: packUints(500_000n, 500_000n), // verificationGasLimit | callGasLimit (session caps)
    preVerificationGas: 60_000n,
    gasFees: packUints(1_000_000_000n, 2_000_000_000n), // maxPriorityFee | maxFee
    paymasterAndData: "0x",
    signature: "0x",
  };
}

async function deployBase(entryPointAddr) {
  const [owner, keySigner, bundler, other] = await ethers.getSigners();
  const token = await (await ethers.getContractFactory("MockUSD8")).deploy();
  const stub = await (await ethers.getContractFactory("LaybyStub")).deploy(await token.getAddress());
  const factory = await (await ethers.getContractFactory("LaybyAccountFactory")).deploy(entryPointAddr);
  return { owner, keySigner, bundler, other, token, stub, factory };
}

async function createAccount(factory, owner, salt = 0n) {
  const addr = await factory.getFunction("getAddress")(owner.address, salt);
  await (await factory.createAccount(owner.address, salt)).wait();
  return ethers.getContractAt("LaybyAccount", addr);
}


// Two Pull-mode plans on one account, same collector key, real Layby. Returns what tests need.
async function twoPlanSetup({ owner, keySigner, token, factory }, epAddr) {
  const [, , , , merchant, , feeRec] = await ethers.getSigners();
  const layby = await (await ethers.getContractFactory("Layby")).deploy(await token.getAddress(), feeRec.address, 100);
  const nft = await (await ethers.getContractFactory("DemoPass")).deploy();
  const laybyAddr = await layby.getAddress();
  await layby.setNftAllowed(await nft.getAddress(), true);
  await nft.mint(merchant.address, "ipfs://a");
  await nft.mint(merchant.address, "ipfs://b");
  await nft.connect(merchant).setApprovalForAll(laybyAddr, true);
  for (const t of [1, 2]) await layby.connect(merchant).list(await nft.getAddress(), t, 1_000_000n, 2500, 3, 120, 60, 1000);
  const account = await createAccount(factory, owner, 99n);
  const accAddr = await account.getAddress();
  await token.mint(accAddr, 10_000_000n);
  const tk = await token.getAddress();
  await account.connect(owner).execute(tk, 0, token.interface.encodeFunctionData("approve", [laybyAddr, 2_000_000n]));
  const payNextSel = layby.interface.getFunction("payNext").selector;
  for (const id of [1n, 2n]) {
    const now = BigInt(await time.latest());
    await account.connect(owner).execute(laybyAddr, 0, layby.interface.encodeFunctionData("checkout", [id, now + 1n]));
    const s = { target: laybyAddr, selector: payNextSel, planId: id, validAfter: 0, validUntil: Number(now) + 86_400, usesLeft: 3 };
    await expect(account.connect(owner).addSession(keySigner.address, s))
      .to.emit(account, "SessionAdded").withArgs(keySigner.address, id, s.validUntil, 3);
  }
  void epAddr;
  return { layby, laybyAddr, account, accAddr };
}

const describeFork = process.env.FORK === "1" ? describe : describe.skip;

describeFork("LaybyAccount on Aevum fork (real EntryPoint v0.7)", function () {
  this.timeout(300_000);
  let owner, keySigner, bundler, other, token, stub, factory, ep, account, accAddr;
  let payNextSel, checkoutSel;

  async function sendOp(op, signer) {
    const hash = await ep.getUserOpHash(op);
    const sig = await signer.signMessage(ethers.getBytes(hash));
    return { ...op, signature: sig };
  }
  async function sessionOp(callData, key = keySigner) {
    const nonce = await ep.getNonce(accAddr, 0);
    const op = baseOp(accAddr, nonce, callData);
    const hash = await ep.getUserOpHash(op);
    const sig = await key.signMessage(ethers.getBytes(hash));
    return { ...op, signature: ethers.concat([key.address, sig]) };
  }
  const execData = (target, value, data) => account.interface.encodeFunctionData("execute", [target, value, data]);
  const handle = (op) => ep.connect(bundler).handleOps([op], bundler.address);

  beforeEach(async () => {
    ({ owner, keySigner, bundler, other, token, stub, factory } = await deployBase(ENTRYPOINT));
    ep = new ethers.Contract(ENTRYPOINT, EP_ABI, bundler);
    account = await createAccount(factory, owner);
    accAddr = await account.getAddress();
    await ep.depositTo(accAddr, { value: ethers.parseEther("1") });
    payNextSel = stub.interface.getFunction("payNext").selector;
    checkoutSel = stub.interface.getFunction("checkout").selector;

    // owner sets up the plan directly: fund, approve, checkout plan 1
    await token.mint(accAddr, 10_000_000n);
    await account.connect(owner).execute(await token.getAddress(), 0, token.interface.encodeFunctionData("approve", [await stub.getAddress(), ethers.MaxUint256]));
    const now = await time.latest();
    await account.connect(owner).execute(await stub.getAddress(), 0, stub.interface.encodeFunctionData("checkout", [1, now]));
  });

  async function addSession(over = {}) {
    const now = await time.latest();
    const s = { target: await stub.getAddress(), selector: payNextSel, planId: 1n, validAfter: 0, validUntil: now + 86_400, usesLeft: 3, ...over };
    await account.connect(owner).addSession(keySigner.address, s);
    return s;
  }

  it("owner can execute directly", async () => {
    await expect(account.connect(owner).execute(await token.getAddress(), 0, token.interface.encodeFunctionData("transfer", [other.address, 5n])))
      .to.changeTokenBalances(token, [accAddr, other], [-5n, 5n]);
    await expect(account.connect(other).execute(await token.getAddress(), 0, "0x")).to.be.reverted;
  });

  it("owner-signed userOp executes via EntryPoint", async () => {
    // counterfactual account deployed through initCode in the same op
    const salt = 7n;
    const cfAddr = await factory.getFunction("getAddress")(owner.address, salt);
    expect(await ethers.provider.getCode(cfAddr)).to.equal("0x");
    await ep.depositTo(cfAddr, { value: ethers.parseEther("1") });
    await token.mint(cfAddr, 100n);
    const initCode = ethers.concat([await factory.getAddress(), factory.interface.encodeFunctionData("createAccount", [owner.address, salt])]);
    const cd = execData(await token.getAddress(), 0, token.interface.encodeFunctionData("transfer", [other.address, 40n]));
    const deployOp = baseOp(cfAddr, await ep.getNonce(cfAddr, 0), cd, initCode);
    deployOp.accountGasLimits = packUints(3_000_000n, 500_000n); // account deployment needs more verification gas
    const op = await sendOp(deployOp, owner);
    await expect(handle(op)).to.changeTokenBalances(token, [cfAddr, other], [-40n, 40n]);
    expect(await ethers.provider.getCode(cfAddr)).to.not.equal("0x");
    // signature from someone else is rejected
    const bad = await sendOp(baseOp(cfAddr, await ep.getNonce(cfAddr, 0), cd), other);
    await expect(handle(bad)).to.be.revertedWithCustomError(ep, "FailedOp").withArgs(0, "AA24 signature error");
  });

  it("session key pays payNext for its plan", async () => {
    await addSession({ usesLeft: 2 });
    const amount = await stub.INSTALMENT();
    const op = await sessionOp(execData(await stub.getAddress(), 0, stub.interface.encodeFunctionData("payNext", [1])));
    await expect(handle(op)).to.emit(stub, "Paid").withArgs(1, 1, amount, accAddr);
    expect((await account.sessions(keySigner.address, 1n)).usesLeft).to.equal(1);
  });

  it("session key rejected for other plan id", async () => {
    await addSession();
    const op = await sessionOp(execData(await stub.getAddress(), 0, stub.interface.encodeFunctionData("payNext", [2])));
    await expect(handle(op)).to.be.revertedWithCustomError(ep, "FailedOp").withArgs(0, "AA24 signature error");
  });

  it("session key rejected for other selector", async () => {
    await addSession();
    const op = await sessionOp(execData(await stub.getAddress(), 0, stub.interface.encodeFunctionData("checkout", [1, 0])));
    await expect(handle(op)).to.be.revertedWithCustomError(ep, "FailedOp").withArgs(0, "AA24 signature error");
    // not execute() at all (executeBatch) is rejected too
    const batch = account.interface.encodeFunctionData("executeBatch", [[await stub.getAddress()], [stub.interface.encodeFunctionData("payNext", [1])]]);
    await expect(handle(await sessionOp(batch))).to.be.revertedWithCustomError(ep, "FailedOp").withArgs(0, "AA24 signature error");
  });

  it("session key rejected for other target", async () => {
    await addSession();
    // same selector + plan id, but aimed at the token
    const data = ethers.concat([payNextSel, ethers.AbiCoder.defaultAbiCoder().encode(["uint256"], [1])]);
    const op = await sessionOp(execData(await token.getAddress(), 0, data));
    await expect(handle(op)).to.be.revertedWithCustomError(ep, "FailedOp").withArgs(0, "AA24 signature error");
    // right target but non-zero value
    const op2 = await sessionOp(execData(await stub.getAddress(), 1, stub.interface.encodeFunctionData("payNext", [1])));
    await expect(handle(op2)).to.be.revertedWithCustomError(ep, "FailedOp").withArgs(0, "AA24 signature error");
  });

  it("session key rejected after revoke / uses exhausted / expired", async () => {
    const payData = async () => execData(await stub.getAddress(), 0, stub.interface.encodeFunctionData("payNext", [1]));
    // uses exhausted
    await addSession({ usesLeft: 1 });
    await handle(await sessionOp(await payData()));
    await expect(handle(await sessionOp(await payData()))).to.be.revertedWithCustomError(ep, "FailedOp").withArgs(0, "AA24 signature error");
    // revoke
    await addSession({ usesLeft: 5 });
    await expect(account.connect(owner).revokeSession(keySigner.address, 1n)).to.emit(account, "SessionRevoked").withArgs(keySigner.address, 1n);
    await expect(handle(await sessionOp(await payData()))).to.be.revertedWithCustomError(ep, "FailedOp").withArgs(0, "AA24 signature error");
    // expired
    const now = await time.latest();
    await addSession({ usesLeft: 5, validUntil: now + 100 });
    await time.increase(200);
    await expect(handle(await sessionOp(await payData()))).to.be.revertedWithCustomError(ep, "FailedOp").withArgs(0, "AA22 expired or not due");
  });

  it("one key, two plans on one account: both pay to PaidOff through the EntryPoint", async () => {
    const t = await twoPlanSetup({ owner, keySigner, token, factory }, ENTRYPOINT);
    await ep.depositTo(t.accAddr, { value: ethers.parseEther("1") });
    for (let k = 1; k <= 3; k++) {
      for (const id of [1n, 2n]) {
        const cd = t.account.interface.encodeFunctionData("execute", [t.laybyAddr, 0, t.layby.interface.encodeFunctionData("payNext", [id])]);
        const op = baseOp(t.accAddr, await ep.getNonce(t.accAddr, 0), cd);
        const h = await ep.getUserOpHash(op);
        op.signature = ethers.concat([keySigner.address, await keySigner.signMessage(ethers.getBytes(h))]);
        await expect(handle(op)).to.emit(t.layby, "Paid");
      }
    }
    expect(await t.layby.status(1)).to.equal(3n); // PaidOff
    expect(await t.layby.status(2)).to.equal(3n);
    expect((await t.account.sessions(keySigner.address, 1n)).usesLeft).to.equal(0);
    expect((await t.account.sessions(keySigner.address, 2n)).usesLeft).to.equal(0);
  });

  it("factory address is deterministic", async () => {
    const predicted = await factory.getFunction("getAddress")(other.address, 42n);
    await factory.createAccount(other.address, 42n);
    expect(await ethers.provider.getCode(predicted)).to.not.equal("0x");
    expect(await factory.createAccount.staticCall(other.address, 42n)).to.equal(predicted); // idempotent
    await factory.createAccount(other.address, 42n);
    expect(await factory.getFunction("getAddress")(other.address, 43n)).to.not.equal(predicted);
    expect(await factory.getFunction("getAddress")(owner.address, 42n)).to.not.equal(predicted);
    const acc = await ethers.getContractAt("LaybyAccount", predicted);
    expect(await acc.owner()).to.equal(other.address);
    expect(await acc.entryPoint()).to.equal(ENTRYPOINT);
  });
});

// Runs without a fork: an EOA plays the EntryPoint so validateUserOp logic is exercised directly.
describe("LaybyAccount validation (local, EOA as EntryPoint)", () => {
  let owner, keySigner, bundler, other, token, stub, factory, account, accAddr, epSigner;
  const hash = ethers.keccak256(ethers.toUtf8Bytes("op"));
  let payNextSel;

  beforeEach(async () => {
    const signers = await ethers.getSigners();
    epSigner = signers[5];
    ({ owner, keySigner, bundler, other, token, stub, factory } = await deployBase(epSigner.address));
    account = await createAccount(factory, owner);
    accAddr = await account.getAddress();
    payNextSel = stub.interface.getFunction("payNext").selector;
  });

  const execData = (target, value, data) => account.interface.encodeFunctionData("execute", [target, value, data]);
  async function opWith(callData, signer, asSession) {
    const op = baseOp(accAddr, 0n, callData);
    const sig = await signer.signMessage(ethers.getBytes(hash));
    op.signature = asSession ? ethers.concat([signer.address, sig]) : sig;
    return op;
  }
  const validate = (op, missing = 0n) => account.connect(epSigner).validateUserOp.staticCall(op, hash, missing);
  const payNext = async (id) => execData(await stub.getAddress(), 0, stub.interface.encodeFunctionData("payNext", [id]));
  async function addSession(over = {}) {
    const s = { target: await stub.getAddress(), selector: payNextSel, planId: 1n, validAfter: 10, validUntil: 2_000_000_000, usesLeft: 2, ...over };
    await expect(account.connect(owner).addSession(keySigner.address, s))
      .to.emit(account, "SessionAdded").withArgs(keySigner.address, s.planId, s.validUntil, s.usesLeft);
    return s;
  }
  const packed = (until, after) => (BigInt(until) << 160n) | (BigInt(after) << 208n);

  it("validateUserOp is EntryPoint only", async () => {
    const op = await opWith(await payNext(1), owner, false);
    await expect(account.connect(owner).validateUserOp(op, hash, 0)).to.be.reverted;
  });

  it("owner signature validates (0), wrong signer fails (1)", async () => {
    expect(await validate(await opWith("0x", owner, false))).to.equal(0n);
    expect(await validate(await opWith("0x", other, false))).to.equal(1n);
  });

  it("session key: success packs window and decrements uses only on success", async () => {
    await addSession();
    expect(await validate(await opWith(await payNext(1), keySigner, true))).to.equal(packed(2_000_000_000, 10));
    await account.connect(epSigner).validateUserOp(await opWith(await payNext(2), keySigner, true), hash, 0);
    expect((await account.sessions(keySigner.address, 1n)).usesLeft).to.equal(2); // failure: no decrement
    await account.connect(epSigner).validateUserOp(await opWith(await payNext(1), keySigner, true), hash, 0);
    expect((await account.sessions(keySigner.address, 1n)).usesLeft).to.equal(1);
  });

  it("session key: rejects wrong plan, selector, target, value, non-execute, wrong signer, revoked, exhausted", async () => {
    await addSession({ usesLeft: 1 });
    const st = await stub.getAddress();
    const tk = await token.getAddress();
    const data1 = stub.interface.encodeFunctionData("payNext", [1]);
    const cases = [
      execData(st, 0, stub.interface.encodeFunctionData("payNext", [2])),
      execData(st, 0, stub.interface.encodeFunctionData("checkout", [1, 0])),
      execData(tk, 0, data1),
      execData(st, 1, data1),
      execData(st, 0, payNextSel), // too short to hold plan id
      account.interface.encodeFunctionData("executeBatch", [[st], [data1]]),
      "0x",
    ];
    for (const cd of cases) expect(await validate(await opWith(cd, keySigner, true))).to.equal(1n);
    // another key claiming keySigner's session
    const forged = await opWith(await payNext(1), other, false);
    forged.signature = ethers.concat([keySigner.address, forged.signature]);
    expect(await validate(forged)).to.equal(1n);
    // exhausted
    await account.connect(epSigner).validateUserOp(await opWith(await payNext(1), keySigner, true), hash, 0);
    expect(await validate(await opWith(await payNext(1), keySigner, true))).to.equal(1n);
    // revoked
    await addSession({ usesLeft: 5 });
    await account.connect(owner).revokeSession(keySigner.address, 1n);
    expect(await validate(await opWith(await payNext(1), keySigner, true))).to.equal(1n);
  });

  it("pays missing funds to the EntryPoint", async () => {
    await owner.sendTransaction({ to: accAddr, value: 1000n });
    const op = await opWith("0x", owner, false);
    await expect(account.connect(epSigner).validateUserOp(op, hash, 300n)).to.changeEtherBalances([accAddr, epSigner], [-300n, 300n]);
  });

  it("only owner or self manage sessions; entry point or owner execute", async () => {
    const s = { target: await stub.getAddress(), selector: payNextSel, planId: 1n, validAfter: 0, validUntil: 0, usesLeft: 1 };
    await expect(account.connect(other).addSession(keySigner.address, s)).to.be.reverted;
    await expect(account.connect(other).revokeSession(keySigner.address, 1n)).to.be.reverted;
    // self-call path: owner adds a session through execute -> addSession
    await account.connect(owner).execute(accAddr, 0, account.interface.encodeFunctionData("addSession", [keySigner.address, s]));
    expect((await account.sessions(keySigner.address, 1n)).usesLeft).to.equal(1);
    await expect(account.connect(other).execute(accAddr, 0, "0x")).to.be.reverted;
    await expect(account.connect(other).executeBatch([], [])).to.be.reverted;
    await token.mint(accAddr, 10n);
    await account.connect(epSigner).executeBatch([await token.getAddress()], [token.interface.encodeFunctionData("transfer", [other.address, 3n])]);
    expect(await token.balanceOf(other.address)).to.equal(3n);
  });

  it("session op with a paymaster is rejected", async () => {
    await addSession();
    const op = await opWith(await payNext(1), keySigner, true);
    op.paymasterAndData = ethers.concat([other.address, ethers.zeroPadValue("0x01", 32)]);
    expect(await validate(op)).to.equal(1n);
    await account.connect(epSigner).validateUserOp(op, hash, 0);
    expect((await account.sessions(keySigner.address, 1n)).usesLeft).to.equal(2); // no use consumed
  });

  it("session op over gas caps is rejected", async () => {
    await addSession();
    const pay = await payNext(1);
    const ok = await opWith(pay, keySigner, true);
    expect(await validate(ok)).to.not.equal(1n); // baseline at the caps passes
    const tweaks = [
      (op) => { op.accountGasLimits = packUints(500_001n, 500_000n); },
      (op) => { op.accountGasLimits = packUints(500_000n, 500_001n); },
      (op) => { op.preVerificationGas = 100_001n; },
    ];
    for (const t of tweaks) {
      const op = await opWith(pay, keySigner, true);
      t(op);
      expect(await validate(op)).to.equal(1n);
      await account.connect(epSigner).validateUserOp(op, hash, 0);
    }
    expect((await account.sessions(keySigner.address, 1n)).usesLeft).to.equal(2);
    // owner ops are not capped
    const own = await opWith(pay, owner, false);
    own.accountGasLimits = packUints(5_000_000n, 5_000_000n);
    own.preVerificationGas = 1_000_000n;
    expect(await validate(own)).to.equal(0n);
  });

  it("session op with maxFee above cap is rejected", async () => {
    await addSession();
    expect(await account.sessionMaxFeePerGas()).to.equal(10_000_000_000n);
    const pay = await payNext(1);
    const at = await opWith(pay, keySigner, true);
    at.gasFees = packUints(1n, 10_000_000_000n);
    expect(await validate(at)).to.not.equal(1n);
    const over = await opWith(pay, keySigner, true);
    over.gasFees = packUints(1n, 10_000_000_001n);
    expect(await validate(over)).to.equal(1n);
    await account.connect(epSigner).validateUserOp(over, hash, 0);
    expect((await account.sessions(keySigner.address, 1n)).usesLeft).to.equal(2);
    // owner (or self) can raise the cap; others cannot
    await expect(account.connect(other).setSessionMaxFeePerGas(20_000_000_000n)).to.be.reverted;
    await account.connect(owner).setSessionMaxFeePerGas(20_000_000_000n);
    expect(await validate(over)).to.not.equal(1n);
    await account.connect(owner).execute(accAddr, 0, account.interface.encodeFunctionData("setSessionMaxFeePerGas", [1n]));
    expect(await account.sessionMaxFeePerGas()).to.equal(1n);
  });

  it("addSession rejects self/entrypoint target and bad windows", async () => {
    const base = { target: await stub.getAddress(), selector: payNextSel, planId: 1n, validAfter: 100, validUntil: 200, usesLeft: 1 };
    const bad = [
      { target: accAddr },
      { target: epSigner.address },
      { validUntil: 100 }, // == validAfter
      { validUntil: 50 }, // < validAfter
      { usesLeft: 0 },
      { target: ethers.ZeroAddress },
    ];
    for (const o of bad) {
      await expect(account.connect(owner).addSession(keySigner.address, { ...base, ...o })).to.be.revertedWithCustomError(account, "BadSession");
    }
    await expect(account.connect(owner).addSession(ethers.ZeroAddress, base)).to.be.revertedWithCustomError(account, "BadSession");
    await account.connect(owner).addSession(keySigner.address, base);
    await account.connect(owner).addSession(keySigner.address, { ...base, validUntil: 0 }); // 0 = no expiry still allowed
  });

  it("sessions are per (key, plan): two plans with one key both pay to PaidOff", async () => {
    const t = await twoPlanSetup({ owner, keySigner, token, factory }, epSigner.address);
    const acct = t.account.connect(epSigner);
    // this account's EntryPoint is the EOA epSigner (factory was deployed with it)
    for (let k = 1; k <= 3; k++) {
      for (const id of [1n, 2n]) {
        const cd = t.account.interface.encodeFunctionData("execute", [t.laybyAddr, 0, t.layby.interface.encodeFunctionData("payNext", [id])]);
        const op = baseOp(t.accAddr, 0n, cd);
        op.signature = ethers.concat([keySigner.address, await keySigner.signMessage(ethers.getBytes(hash))]);
        expect(await acct.validateUserOp.staticCall(op, hash, 0)).to.not.equal(1n);
        await acct.validateUserOp(op, hash, 0);
        await acct.execute(t.laybyAddr, 0, t.layby.interface.encodeFunctionData("payNext", [id]));
        expect((await t.account.sessions(keySigner.address, id)).usesLeft).to.equal(BigInt(3 - k));
      }
    }
    expect(await t.layby.status(1)).to.equal(3n); // PaidOff
    expect(await t.layby.status(2)).to.equal(3n);
    // revoking one plan's session leaves the other alone
    const s = { target: t.laybyAddr, selector: t.layby.interface.getFunction("payNext").selector, validAfter: 0, validUntil: 0, usesLeft: 1 };
    await t.account.connect(owner).addSession(keySigner.address, { ...s, planId: 7n });
    await t.account.connect(owner).addSession(keySigner.address, { ...s, planId: 8n });
    await expect(t.account.connect(owner).revokeSession(keySigner.address, 7n)).to.emit(t.account, "SessionRevoked").withArgs(keySigner.address, 7n);
    expect((await t.account.sessions(keySigner.address, 7n)).usesLeft).to.equal(0);
    expect((await t.account.sessions(keySigner.address, 8n)).usesLeft).to.equal(1);
  });

  it("factory address is deterministic (local)", async () => {
    const p = await factory.getFunction("getAddress")(other.address, 1n);
    expect(await factory.createAccount.staticCall(other.address, 1n)).to.equal(p);
    await factory.createAccount(other.address, 1n);
    expect(await factory.createAccount.staticCall(other.address, 1n)).to.equal(p);
  });
});

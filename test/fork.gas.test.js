// Gas measured against the REAL tUSD8 (FiatToken proxy) and the real EntryPoint v0.7 on an Aevum fork.
// The collector's and e2e's fixed gas limits are these measurements × 1.5 (see collector/src/act.js,
// collector/src/userop.js). Prints a table; asserts each measurement stays under its limit.
//   npm run test:fork -- test/fork.gas.test.js
const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const { signAuths } = require("./helpers/sign");
const { GAS_LIMIT } = require("../collector/src/act.js");
const { GAS } = require("../collector/src/userop.js");

const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";
const ENTRYPOINT = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
const FIAT_ABI = [
  "function masterMinter() view returns (address)",
  "function configureMinter(address minter, uint256 amount) returns (bool)",
  "function mint(address to, uint256 amount) returns (bool)",
  "function balanceOf(address) view returns (uint256)",
  "function approve(address, uint256) returns (bool)",
  "function name() view returns (string)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
];
const EP_ABI = [
  "function handleOps((address sender,uint256 nonce,bytes initCode,bytes callData,bytes32 accountGasLimits,uint256 preVerificationGas,bytes32 gasFees,bytes paymasterAndData,bytes signature)[] ops, address beneficiary)",
  "function getUserOpHash((address sender,uint256 nonce,bytes initCode,bytes callData,bytes32 accountGasLimits,uint256 preVerificationGas,bytes32 gasFees,bytes paymasterAndData,bytes signature) op) view returns (bytes32)",
  "function getNonce(address sender, uint192 key) view returns (uint256)",
  "function depositTo(address account) payable",
  "event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)",
];
const pack = (hi, lo) => ethers.solidityPacked(["uint128", "uint128"], [hi, lo]);
const COUNT = 12; // MAX_COUNT: worst case for checkout and for foreclose's stored-sig cleanup
const PRICE = 12_000_000n;
const INTERVAL = 120;
const GRACE = 60;

const describeFork = process.env.FORK === "1" ? describe : describe.skip;

describeFork("gas on Aevum fork: real tUSD8 + real EntryPoint", function () {
  this.timeout(900_000);
  const rows = [];
  let token, nft, layby, laybyAddr, owner, bundler, minter;

  async function fund(to, amount) {
    await token.connect(minter).mint(to, amount);
  }

  async function freshListing() {
    // fresh merchant + fee recipient each time: their first tUSD8 credit is the expensive case
    const merchant = ethers.Wallet.createRandom().connect(ethers.provider);
    await owner.sendTransaction({ to: merchant.address, value: ethers.parseEther("1") });
    const id = (await nft.nextId());
    await nft.mint(merchant.address, "ipfs://gas");
    await nft.connect(merchant).setApprovalForAll(laybyAddr, true);
    await layby.connect(merchant).list(await nft.getAddress(), id, PRICE, 2500, COUNT, INTERVAL, GRACE, 1000);
    return { merchant, id: await layby.listingCount() };
  }

  before(async () => {
    [owner, bundler] = await ethers.getSigners();
    token = new ethers.Contract(TUSD8, FIAT_ABI, owner);
    const mm = await token.masterMinter();
    await network.provider.request({ method: "hardhat_impersonateAccount", params: [mm] });
    await network.provider.request({ method: "hardhat_setBalance", params: [mm, "0xDE0B6B3A7640000"] });
    const mmSigner = await ethers.getSigner(mm);
    minter = (await ethers.getSigners())[7];
    await token.connect(mmSigner).configureMinter(minter.address, 10n ** 15n);
    const feeRec = ethers.Wallet.createRandom().address;
    layby = await (await ethers.getContractFactory("Layby")).deploy(TUSD8, feeRec, 100);
    laybyAddr = await layby.getAddress();
    nft = await (await ethers.getContractFactory("DemoPass")).deploy();
    await layby.setNftAllowed(await nft.getAddress(), true);
  });

  after(() => {
    console.log("\n      gas measured (real tUSD8):");
    for (const r of rows) console.log(`        ${r.what.padEnd(42)} ${String(r.gas).padStart(8)}`);
  });

  it("Auth mode: checkoutWithAuths (12 instalments), collect k = 1..12 (12 = payoff)", async () => {
    const { id } = await freshListing();
    const buyer = ethers.Wallet.createRandom().connect(ethers.provider);
    await owner.sendTransaction({ to: buyer.address, value: ethers.parseEther("1") });
    await fund(buyer.address, PRICE);
    const start = BigInt(await time.latest()) + 2n;
    const sigs = await signAuths(token, buyer, layby, id, start);
    const r0 = await (await layby.connect(buyer).checkoutWithAuths(id, start, sigs)).wait();
    rows.push({ what: "checkoutWithAuths (12 instalments)", gas: r0.gasUsed });
    let max = 0n;
    for (let k = 1; k <= COUNT; k++) {
      const nd = await layby.nextDue(id);
      await time.increaseTo(nd.validAfter + 1n);
      const r = await (await layby.connect(bundler).collect(id, { gasLimit: 2_000_000n })).wait();
      if (k === 1 || k === COUNT) rows.push({ what: `collect k=${k}${k === COUNT ? " (payoff + NFT)" : ""}`, gas: r.gasUsed });
      if (r.gasUsed > max) max = r.gasUsed;
    }
    expect(await layby.status(id)).to.equal(3n);
    rows.push({ what: "collect max over k", gas: max });
    expect(max * 3n / 2n <= GAS_LIMIT.collect).to.equal(true, `collect limit ${GAS_LIMIT.collect} < 1.5 × ${max}`);
  });

  it("Auth mode: foreclose with no instalment paid (refund to an empty balance, 12 sigs cleared)", async () => {
    const { id } = await freshListing();
    const buyer = ethers.Wallet.createRandom().connect(ethers.provider);
    await owner.sendTransaction({ to: buyer.address, value: ethers.parseEther("1") });
    await fund(buyer.address, await layby.amountOf(id, 0)); // only the down payment: the refund credits a zero balance
    const start = BigInt(await time.latest()) + 2n;
    await (await layby.connect(buyer).checkoutWithAuths(id, start, await signAuths(token, buyer, layby, id, start))).wait();
    const nd = await layby.nextDue(id);
    await time.increaseTo(nd.validBefore);
    const r = await (await layby.connect(bundler).foreclose(id, { gasLimit: 2_000_000n })).wait();
    rows.push({ what: "foreclose (12-count plan, none paid)", gas: r.gasUsed });
    expect(await layby.status(id)).to.equal(4n);
    expect(r.gasUsed * 3n / 2n <= GAS_LIMIT.foreclose).to.equal(true, `foreclose limit ${GAS_LIMIT.foreclose} < 1.5 × ${r.gasUsed}`);
  });

  it("Pull mode: session-key UserOp payNext k = 1..12 through the EntryPoint (12 = payoff)", async () => {
    const { id } = await freshListing();
    const ep = new ethers.Contract(ENTRYPOINT, EP_ABI, bundler);
    const factory = await (await ethers.getContractFactory("LaybyAccountFactory")).deploy(ENTRYPOINT);
    const accOwner = ethers.Wallet.createRandom().connect(ethers.provider);
    await owner.sendTransaction({ to: accOwner.address, value: ethers.parseEther("1") });
    const accAddr = await factory.getFunction("getAddress")(accOwner.address, 0n);
    await (await factory.createAccount(accOwner.address, 0n)).wait();
    const account = await ethers.getContractAt("LaybyAccount", accAddr);
    await ep.depositTo(accAddr, { value: ethers.parseEther("1") });
    await fund(accAddr, PRICE);
    const key = ethers.Wallet.createRandom();
    const start = BigInt(await time.latest()) + 2n;
    const session = {
      target: laybyAddr, selector: layby.interface.getFunction("payNext").selector, planId: id,
      validAfter: 0, validUntil: Number(start) + COUNT * INTERVAL + GRACE + 600, usesLeft: COUNT,
    };
    const rc = await (await account.connect(accOwner).executeBatch(
      [TUSD8, laybyAddr, accAddr],
      [
        token.interface.encodeFunctionData("approve", [laybyAddr, PRICE]),
        layby.interface.encodeFunctionData("checkout", [id, start]),
        account.interface.encodeFunctionData("addSession", [key.address, session]),
      ],
    )).wait();
    rows.push({ what: "account checkout batch (approve+checkout+session)", gas: rc.gasUsed });

    const execData = account.interface.encodeFunctionData("execute", [laybyAddr, 0, layby.interface.encodeFunctionData("payNext", [id])]);
    let maxCall = 0n;
    let maxOps = 0n;
    for (let k = 1; k <= COUNT; k++) {
      const nd = await layby.nextDue(id);
      await time.increaseTo(nd.validAfter + 1n);
      // inner call gas: execute(payNext) as the EntryPoint calls it, minus the 21k tx base and calldata
      const est = await ethers.provider.estimateGas({ from: ENTRYPOINT, to: accAddr, data: execData });
      const callData = BigInt(ethers.getBytes(execData).reduce((a, b) => a + (b ? 16 : 4), 0));
      const call = est - 21_000n - callData;
      if (call > maxCall) maxCall = call;
      const op = {
        sender: accAddr, nonce: await ep.getNonce(accAddr, 0), initCode: "0x", callData: execData,
        accountGasLimits: pack(GAS.verification, GAS.call), preVerificationGas: GAS.preVerification,
        gasFees: pack(2_000_000_000n, 2_000_000_000n), paymasterAndData: "0x", signature: "0x",
      };
      const h = await ep.getUserOpHash(op);
      op.signature = ethers.concat([key.address, key.signingKey.sign(ethers.hashMessage(ethers.getBytes(h))).serialized]);
      const r = await (await ep.handleOps([op], bundler.address, { gasLimit: 3_000_000n })).wait();
      const ev = r.logs.map((l) => { try { return ep.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "UserOperationEvent");
      expect(ev.args.success).to.equal(true, `UserOp k=${k} failed`);
      if (r.gasUsed > maxOps) maxOps = r.gasUsed;
      if (k === 1 || k === COUNT) {
        rows.push({ what: `payNext inner call k=${k}${k === COUNT ? " (payoff + NFT)" : ""}`, gas: call });
        rows.push({ what: `handleOps tx k=${k}`, gas: r.gasUsed });
      }
    }
    expect(await layby.status(id)).to.equal(3n);
    rows.push({ what: "payNext inner call max", gas: maxCall });
    rows.push({ what: "handleOps tx max", gas: maxOps });
    expect(maxCall * 3n / 2n <= GAS.call).to.equal(true, `call limit ${GAS.call} < 1.5 × ${maxCall}`);
    expect(maxOps * 3n / 2n <= GAS_LIMIT.handleOps).to.equal(true, `handleOps limit ${GAS_LIMIT.handleOps} < 1.5 × ${maxOps}`);
    expect(GAS.call <= 500_000n).to.equal(true);
  });
});

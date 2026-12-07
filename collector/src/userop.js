// ERC-4337 v0.7 UserOperation helpers for session-key payNext calls.
const { ethers } = require("ethers");
const { ACCOUNT_ABI, LAYBY_ABI } = require("./abi.js");

// Fixed gas limits. Verification is configurable, but the collector only ever pays for accounts
// that already exist (a UserOp with initCode would need ~3M and is never sent).
// call: execute(payNext) measured at 160,762 on an Aevum fork with the real tUSD8 for the final
// instalment (payoff: three token transfers + the NFT), × 1.5 → 245,000 (test/fork.gas.test.js).
// An out-of-gas there would use up the session's last use, so this must never be tight.
const GAS = { verification: 300_000n, call: 245_000n, preVerification: 60_000n };
// LaybyAccount refuses session-key ops above these (contracts/aa/LaybyAccount.sol).
const SESSION_CAPS = { verification: 500_000n, call: 500_000n, preVerification: 100_000n };
const DEFAULT_SESSION_MAX_FEE = 10_000_000_000n; // 10 gwei, the account's default sessionMaxFeePerGas

const accountIface = new ethers.Interface(ACCOUNT_ABI);
const laybyIface = new ethers.Interface(LAYBY_ABI);

const packUint128 = (hi, lo) => ethers.zeroPadValue(ethers.toBeHex((BigInt(hi) << 128n) | BigInt(lo)), 32);
const addressOf = async (x) => (typeof x === "string" ? x : x.target ?? (await x.getAddress()));
const providerOf = (c) => c.runner?.provider ?? c.runner ?? c.provider;

/** The account's sessionMaxFeePerGas, or the contract default if it can't be read. */
async function sessionMaxFee(sender, provider) {
  try {
    const acct = new ethers.Contract(sender, ACCOUNT_ABI, provider);
    return BigInt(await acct.sessionMaxFeePerGas());
  } catch {
    return DEFAULT_SESSION_MAX_FEE;
  }
}

/** maxFeePerGas = min(2 × gasPrice, cap); priority = maxFee. */
function sessionFee(gasPrice, cap) {
  const twice = 2n * BigInt(gasPrice);
  return twice < BigInt(cap) ? twice : BigInt(cap);
}

/** Unsigned PackedUserOperation for account.execute(layby, 0, payNext(planId)). */
async function buildPayNextOp(account, planId, entryPoint, layby, opts = {}) {
  const sender = await addressOf(account);
  const target = await addressOf(layby);
  const provider = providerOf(entryPoint);
  const verification = BigInt(opts.verificationGas ?? GAS.verification);
  const call = BigInt(opts.callGas ?? GAS.call);
  const preVerification = BigInt(opts.preVerificationGas ?? GAS.preVerification);
  if (verification > SESSION_CAPS.verification || call > SESSION_CAPS.call || preVerification > SESSION_CAPS.preVerification) {
    throw new Error("gas limits exceed what a LaybyAccount session key may use");
  }
  const nonce = opts.nonce ?? (await entryPoint.getNonce(sender, 0n));
  const gasPrice = opts.gasPrice ?? BigInt(await provider.send("eth_gasPrice", []));
  const cap = opts.maxFeeCap ?? (await sessionMaxFee(sender, provider));
  // Below the network price the account would refund the collector less than its handleOps costs.
  if (BigInt(cap) < BigInt(gasPrice)) {
    throw Object.assign(new Error("the account's session fee cap is below the network gas price"), { code: "FEE_CAP_TOO_LOW" });
  }
  const fee = sessionFee(gasPrice, cap);
  const inner = laybyIface.encodeFunctionData("payNext", [planId]);
  return {
    sender,
    nonce: BigInt(nonce),
    initCode: "0x",
    callData: accountIface.encodeFunctionData("execute", [target, 0n, inner]),
    accountGasLimits: packUint128(verification, call),
    preVerificationGas: preVerification,
    gasFees: packUint128(fee, fee), // maxPriorityFeePerGas << 128 | maxFeePerGas
    paymasterAndData: "0x",
    signature: "0x",
  };
}

/** Session signature: 20-byte key address ‖ 65-byte sig over toEthSignedMessageHash(userOpHash). */
function signSession(op, userOpHash, sessionWallet) {
  const digest = ethers.hashMessage(ethers.getBytes(userOpHash));
  const sig = sessionWallet.signingKey.sign(digest).serialized;
  return ethers.concat([sessionWallet.address, sig]);
}

/** Submit ops through EntryPoint.handleOps; the collector's key pays gas and is the beneficiary. */
async function sendOps(entryPoint, ops, beneficiary, overrides = {}) {
  return entryPoint.handleOps(ops, beneficiary, overrides);
}

module.exports = { GAS, SESSION_CAPS, buildPayNextOp, signSession, sendOps, packUint128, sessionFee };

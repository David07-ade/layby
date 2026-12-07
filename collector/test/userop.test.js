const test = require("node:test");
const assert = require("node:assert/strict");
const { ethers } = require("ethers");
const { buildPayNextOp, signSession, GAS, packUint128 } = require("../src/userop.js");
const { ACCOUNT_ABI, LAYBY_ABI } = require("../src/abi.js");

const ACCOUNT = "0x1111111111111111111111111111111111111111";
const LAYBY = "0x2222222222222222222222222222222222222222";
const EP = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";

function fakeEntryPoint({ nonce = 5n, gasPrice = 1_000_000_000n } = {}) {
  return {
    target: EP,
    getNonce: async (sender, key) => {
      assert.equal(sender, ACCOUNT);
      assert.equal(key, 0n);
      return nonce;
    },
    runner: { provider: { send: async (m) => (assert.equal(m, "eth_gasPrice"), ethers.toBeHex(gasPrice)) } },
  };
}

test("callData encodes execute(layby,0,payNext(id))", async () => {
  const op = await buildPayNextOp(ACCOUNT, 42n, fakeEntryPoint(), LAYBY, { maxFeeCap: 10n ** 10n });
  const acct = new ethers.Interface(ACCOUNT_ABI);
  const layby = new ethers.Interface(LAYBY_ABI);
  const outer = acct.decodeFunctionData("execute", op.callData);
  assert.equal(outer[0], LAYBY);
  assert.equal(outer[1], 0n);
  assert.equal(outer[2], layby.encodeFunctionData("payNext", [42n]));
  assert.equal(op.sender, ACCOUNT);
  assert.equal(op.nonce, 5n);
  assert.equal(op.initCode, "0x");
  assert.equal(op.paymasterAndData, "0x");
});

test("gas limits and fees are packed v0.7 style", async () => {
  const op = await buildPayNextOp(ACCOUNT, 1n, fakeEntryPoint({ gasPrice: 7n }), LAYBY, { maxFeeCap: 10n ** 10n });
  assert.equal(BigInt(op.accountGasLimits), (300_000n << 128n) | 245_000n);
  assert.equal(op.preVerificationGas, 60_000n);
  assert.equal(BigInt(op.gasFees), (14n << 128n) | 14n, "maxFee = priority = 2 × gasPrice");
  assert.equal(packUint128(1n, 2n), ethers.zeroPadValue(ethers.toBeHex((1n << 128n) | 2n), 32));
  assert.deepEqual(GAS, { verification: 300_000n, call: 245_000n, preVerification: 60_000n });
  const custom = await buildPayNextOp(ACCOUNT, 1n, fakeEntryPoint({ gasPrice: 1n }), LAYBY, { verificationGas: 450_000n, maxFeeCap: 1n });
  assert.equal(BigInt(custom.accountGasLimits) >> 128n, 450_000n);
});

test("fees are capped at the account's sessionMaxFeePerGas and limits at its session caps", async () => {
  const op = await buildPayNextOp(ACCOUNT, 1n, fakeEntryPoint({ gasPrice: 8_000_000_000n }), LAYBY, { maxFeeCap: 10_000_000_000n });
  assert.equal(BigInt(op.gasFees), (10_000_000_000n << 128n) | 10_000_000_000n);
  // unreadable cap (no contract at the fake provider) → the 10 gwei default
  const dflt = await buildPayNextOp(ACCOUNT, 1n, fakeEntryPoint({ gasPrice: 9_000_000_000n }), LAYBY);
  assert.equal(BigInt(dflt.gasFees) & ((1n << 128n) - 1n), 10_000_000_000n);
  await assert.rejects(buildPayNextOp(ACCOUNT, 1n, fakeEntryPoint(), LAYBY, { verificationGas: 3_000_000n, maxFeeCap: 10n ** 10n }));
  await assert.rejects(buildPayNextOp(ACCOUNT, 1n, fakeEntryPoint(), LAYBY, { preVerificationGas: 100_001n, maxFeeCap: 10n ** 10n }));
});

test("refuses (fee_cap_too_low) when the session fee cap is below the network gas price", async () => {
  await assert.rejects(
    buildPayNextOp(ACCOUNT, 1n, fakeEntryPoint({ gasPrice: 2_000_000_000n }), LAYBY, { maxFeeCap: 1_999_999_999n }),
    { code: "FEE_CAP_TOO_LOW" },
  );
  // equal is fine: maxFee = cap = gasPrice
  const op = await buildPayNextOp(ACCOUNT, 1n, fakeEntryPoint({ gasPrice: 2_000_000_000n }), LAYBY, { maxFeeCap: 2_000_000_000n });
  assert.equal(BigInt(op.gasFees) & ((1n << 128n) - 1n), 2_000_000_000n);
});

test("signature is key(20)+sig(65)", () => {
  const wallet = ethers.Wallet.createRandom();
  const hash = ethers.keccak256(ethers.toUtf8Bytes("user op"));
  const sig = signSession({}, hash, wallet);
  const bytes = ethers.getBytes(sig);
  assert.equal(bytes.length, 85);
  assert.equal(ethers.getAddress(ethers.hexlify(bytes.slice(0, 20))), wallet.address);
  // the account recovers over toEthSignedMessageHash(userOpHash)
  const recovered = ethers.recoverAddress(ethers.hashMessage(ethers.getBytes(hash)), ethers.hexlify(bytes.slice(20)));
  assert.equal(recovered, wallet.address);
});

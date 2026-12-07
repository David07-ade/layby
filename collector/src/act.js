// Sends the collector's transactions. Each returns {tx} on success or throws.
// On a busy chain we simulate first so a revert costs no gas. On an idle chain the latest block
// is older than the boundary we're acting on, so a simulation would wrongly say NotDue; we send
// with a fixed gas limit instead, because our tx itself mines a fresh block.
const { ethers } = require("ethers");
const { buildPayNextOp, signSession, sendOps } = require("./userop.js");
const { LAYBY_ABI } = require("./abi.js");

const GAS_LIMIT = { collect: 300_000n, foreclose: 400_000n, handleOps: 1_000_000n };
const WAIT_TIMEOUT_MS = 180_000;
const laybyIface = new ethers.Interface(LAYBY_ABI);

async function mined(tx) {
  const rc = await tx.wait(1, WAIT_TIMEOUT_MS);
  if (!rc || rc.status !== 1) throw Object.assign(new Error("transaction reverted"), { code: "CALL_EXCEPTION", hash: tx.hash });
  return rc;
}

// idle = latest block is not yet past the boundary that makes this call valid
async function callOrSend(contract, method, id, idle, gasLimit) {
  if (idle) return contract[method](id, { gasLimit });
  await contract[method].staticCall(id);
  return contract[method](id);
}

async function collect(layby, id, { idle = false } = {}) {
  const tx = await callOrSend(layby, "collect", id, idle, GAS_LIMIT.collect);
  await mined(tx);
  return { tx: tx.hash };
}

async function foreclose(layby, id, { idle = false } = {}) {
  const tx = await callOrSend(layby, "foreclose", id, idle, GAS_LIMIT.foreclose);
  await mined(tx);
  return { tx: tx.hash };
}

/**
 * payNext through the buyer's LaybyAccount, signed by the collector's session key.
 * payNext has no lower time bound, so it is simulated as the account first: an inner revert would
 * otherwise still use up a session use and the nonce.
 */
async function userop({ entryPoint, layby, account, id, wallet, verificationGas }) {
  const provider = wallet.provider;
  const laybyAddr = layby.target ?? (await layby.getAddress());
  await provider.call({ from: account, to: laybyAddr, data: laybyIface.encodeFunctionData("payNext", [id]) });

  const op = await buildPayNextOp(account, id, entryPoint, laybyAddr, { verificationGas });
  const hash = await entryPoint.getUserOpHash(op);
  op.signature = signSession(op, hash, wallet);

  await entryPoint.handleOps.staticCall([op], wallet.address); // validation failures revert here (FailedOp)
  const tx = await sendOps(entryPoint, [op], wallet.address, { gasLimit: GAS_LIMIT.handleOps });
  const rc = await mined(tx);
  const ev = rc.logs
    .map((l) => { try { return entryPoint.interface.parseLog(l); } catch { return null; } })
    .find((e) => e && e.name === "UserOperationEvent" && e.args.userOpHash === hash);
  if (ev && !ev.args.success) {
    throw Object.assign(new Error("user operation ran but payNext failed"), { code: "CALL_EXCEPTION", hash: tx.hash });
  }
  return { tx: tx.hash, userOpHash: hash };
}

module.exports = { collect, foreclose, userop, GAS_LIMIT };

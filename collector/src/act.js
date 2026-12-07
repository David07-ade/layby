// Builds and sends the collector's transactions. Nothing here waits for a receipt: the tick loop
// sends, records the tx as pending, and checks receipts at the start of the next tick.
//
// On a busy chain we simulate first so a revert costs no gas. On an idle chain the latest block
// is older than the boundary we're acting on, so a simulation would wrongly say NotDue; we skip
// it and use a fixed gas limit, because our tx itself mines a fresh block.
const { ethers } = require("ethers");
const { buildPayNextOp, signSession } = require("./userop.js");
const { LAYBY_ABI, ENTRY_POINT_ABI } = require("./abi.js");

const GAS_LIMIT = { collect: 300_000n, foreclose: 400_000n, handleOps: 1_000_000n };
const laybyIface = new ethers.Interface(LAYBY_ABI);
const epIface = new ethers.Interface(ENTRY_POINT_ABI);

/** collect(id) or foreclose(id) as a tx request; simulated unless the chain is idle. */
async function prepareLayby(layby, method, id, { idle = false } = {}) {
  if (!idle) await layby[method].staticCall(id);
  return { to: layby.target, data: laybyIface.encodeFunctionData(method, [id]), gasLimit: GAS_LIMIT[method] };
}

/**
 * handleOps([payNext UserOp]) as a tx request, signed by the collector's session key.
 * payNext has no lower time bound, so it is simulated as the account first: an inner revert would
 * otherwise still use up a session use and the nonce. handleOps is simulated too (FailedOp).
 */
async function prepareUserop({ entryPoint, layby, account, id, wallet, verificationGas }) {
  const provider = wallet.provider;
  const laybyAddr = layby.target ?? (await layby.getAddress());
  await provider.call({ from: account, to: laybyAddr, data: laybyIface.encodeFunctionData("payNext", [id]) });

  const op = await buildPayNextOp(account, id, entryPoint, laybyAddr, { verificationGas });
  const userOpHash = await entryPoint.getUserOpHash(op);
  op.signature = signSession(op, userOpHash, wallet);
  await entryPoint.handleOps.staticCall([op], wallet.address);
  return {
    req: { to: entryPoint.target, data: epIface.encodeFunctionData("handleOps", [[op], wallet.address]), gasLimit: GAS_LIMIT.handleOps },
    userOpHash,
  };
}

async function networkGasPrice(provider) {
  return BigInt(await provider.send("eth_gasPrice", []));
}

/** Broadcast a request with an explicit nonce and gas price (legacy tx). Returns the hash. */
async function sendRequest(wallet, req, nonce, gasPrice) {
  const tx = await wallet.sendTransaction({
    to: req.to,
    data: req.data,
    gasLimit: BigInt(req.gasLimit),
    nonce: Number(nonce),
    gasPrice: BigInt(gasPrice),
    type: 0,
  });
  return tx.hash;
}

/** A mined handleOps only paid if it emitted UserOperationEvent(userOpHash, success = true). */
function userOpOutcome(receipt, userOpHash) {
  const ev = receipt.logs
    .map((l) => { try { return epIface.parseLog(l); } catch { return null; } })
    .find((e) => e && e.name === "UserOperationEvent" && e.args.userOpHash === userOpHash);
  if (!ev) return { ok: false, error: "no UserOperationEvent for this user operation" };
  if (!ev.args.success) return { ok: false, error: "user operation ran but payNext failed" };
  return { ok: true };
}

module.exports = { prepareLayby, prepareUserop, sendRequest, networkGasPrice, userOpOutcome, GAS_LIMIT };

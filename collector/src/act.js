// Builds and sends the collector's transactions. Nothing here waits for a receipt: the tick loop
// sends, records the tx as pending, and checks receipts at the start of the next tick.
//
// Every tx is simulated first (eth_estimateGas, which reverts like the real call would), so a
// revert costs no gas. Aevum makes a block about every second, so the latest block is current.
// Gas limit = estimate × 1.3; if the estimate fails for a non-revert reason (RPC trouble), the
// call is simulated with eth_call and the fixed limit below is used.
const { ethers } = require("ethers");
const { buildPayNextOp, signSession } = require("./userop.js");
const { LAYBY_ABI, ENTRY_POINT_ABI } = require("./abi.js");
const { isRevert } = require("./retry.js");

// Fallback limits: worst-case gas measured on an Aevum fork against the real tUSD8
// (test/fork.gas.test.js) × 1.5. collect: 201,996 (final instalment: payoff + NFT transfer);
// foreclose: 276,112 (12-instalment plan, none paid, refund to an empty balance). handleOps: one
// session UserOp measured 220,427, but the EntryPoint needs room for the full verification + call
// limits, so 1M.
const GAS_LIMIT = { collect: 305_000n, foreclose: 420_000n, handleOps: 1_000_000n };
const ESTIMATE_NUM = 13n; // × 1.3
const ESTIMATE_DEN = 10n;
const laybyIface = new ethers.Interface(LAYBY_ABI);
const epIface = new ethers.Interface(ENTRY_POINT_ABI);

/** estimate × 1.3, or (after an eth_call simulation) the fixed fallback if the estimate itself failed. */
async function gasFor(fn, args, fallback) {
  try {
    const est = BigInt(await fn.estimateGas(...args));
    return (est * ESTIMATE_NUM + ESTIMATE_DEN - 1n) / ESTIMATE_DEN;
  } catch (e) {
    if (isRevert(e)) throw e;
    await fn.staticCall(...args);
    return fallback;
  }
}

/** collect(id) or foreclose(id) as a tx request, simulated first. */
async function prepareLayby(layby, method, id) {
  const gasLimit = await gasFor(layby[method], [id], GAS_LIMIT[method]);
  return { to: layby.target, data: laybyIface.encodeFunctionData(method, [id]), gasLimit };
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
  const gasLimit = await gasFor(entryPoint.handleOps, [[op], wallet.address], GAS_LIMIT.handleOps);
  return {
    req: { to: entryPoint.target, data: epIface.encodeFunctionData("handleOps", [[op], wallet.address]), gasLimit },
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

module.exports = { prepareLayby, prepareUserop, sendRequest, networkGasPrice, userOpOutcome, gasFor, GAS_LIMIT };

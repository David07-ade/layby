// The call batches a buyer's smart account sends. Pure (ethers passed in), so it is tested in Node.
// Works in Node (require) and the browser (window.LaybyTxPlan).
//
// Rule: never shrink the account's allowance to Layby. tUSD8's approve SETS the allowance, and
// what is already approved is what the collector's later payNext calls (for this plan and any
// other plan on the account) will pull. So: skip the approve when the allowance already covers the
// new need, else approve current + need.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./chaintime.js"));
  else root.LaybyTxPlan = factory(root.LaybyChainTime);
})(this, function (T) {
  /// Pay the next instalment now from the account: [approve?, payNext].
  function payNowBatch(ethers, abi, { token, layby, id, amount, allowance }) {
    const LI = new ethers.Interface(abi.layby);
    const TI = new ethers.Interface(abi.token);
    const targets = [];
    const datas = [];
    const target = T.approveTarget(allowance, amount);
    if (target !== null) {
      targets.push(token);
      datas.push(TI.encodeFunctionData("approve", [layby, target]));
    }
    targets.push(layby);
    datas.push(LI.encodeFunctionData("payNext", [id]));
    return { targets, datas, approve: target };
  }

  /// Checkout from the account: approve (current allowance + price), checkout, and a collector
  /// session for this plan only (sessions are per (key, plan), so other plans keep theirs).
  function checkoutAccountBatch(ethers, abi, { token, layby, account, id, start, listing, allowance, collector, lastBefore }) {
    const LI = new ethers.Interface(abi.layby);
    const TI = new ethers.Interface(abi.token);
    const AI = new ethers.Interface(abi.account);
    const approve = BigInt(allowance) + BigInt(listing.price);
    const targets = [token, layby];
    const datas = [TI.encodeFunctionData("approve", [layby, approve]), LI.encodeFunctionData("checkout", [id, start])];
    let session = null;
    if (collector) {
      session = {
        target: layby, selector: LI.getFunction("payNext").selector, planId: id,
        validAfter: Number(start) + Number(listing.interval), validUntil: Number(lastBefore), usesLeft: Number(listing.count),
      };
      targets.push(account);
      datas.push(AI.encodeFunctionData("addSession", [collector, session]));
    }
    return { targets, datas, approve, session };
  }

  return { payNowBatch, checkoutAccountBatch };
});

// Turns wallet and contract errors into plain sentences.
// Works in Node (require) and the browser (window.LaybyErrors).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LaybyErrors = factory();
})(this, function () {
  const REJECTED = "You closed the wallet prompt. Nothing was paid.";
  const lowBalance = (ctx) =>
    ctx && ctx.deadline
      ? `Not enough tUSD8 for this payment. Top up before ${ctx.deadline}.`
      : "Not enough tUSD8 for this payment. Top up and try again.";

  // Layby custom errors (no arguments) and their 4-byte selectors.
  const NAMED = {
    NotDue: { sel: "0x47a2375f", text: "This payment isn't due yet." },
    WindowClosed: { sel: "0x2f23cfcd", text: "The time to make this payment has passed." },
    WrongStatus: { sel: "0x8e78f0cb", text: "This plan or listing isn't in a state that allows that right now." },
    BadSignature: { sel: "0x5cd5d233", text: "A signature didn't match your wallet. Nothing was paid. Please try again." },
    BadPlan: { sel: "0x2171b80b", text: "Those plan settings aren't allowed. Check the number of payments, interval and grace period." },
    NotBuyer: { sel: "0x472e017e", text: "Only the buyer on this plan can do that." },
    NotMerchant: { sel: "0x3b6405f4", text: "Only the seller of this item can do that." },
    NftNotAllowed: { sel: "0x0a3e7057", text: "Layby doesn't accept items from that collection yet." },
    ERC20InsufficientBalance: { sel: "0xe450d38c", low: true },
    ERC20InsufficientAllowance: { sel: "0xfb8f41b2", text: "The payment wasn't approved for the full amount. Approve it and try again." },
  };

  // Revert strings from tUSD8 (FiatToken v2) and OpenZeppelin.
  const PHRASES = [
    [/exceeds balance|insufficient balance|transfer amount exceeds/i, (c) => lowBalance(c)],
    [/insufficient allowance|exceeds allowance/i, () => NAMED.ERC20InsufficientAllowance.text],
    [/authorization is used or cancel+ed/i, () => "That payment was already made or its authorisation was cancelled."],
    [/authorization is not yet valid/i, () => NAMED.NotDue.text],
    [/authorization is expired/i, () => NAMED.WindowClosed.text],
    [/invalid signature/i, () => NAMED.BadSignature.text],
    [/insufficient funds for (gas|intrinsic)/i, () => GAS],
  ];
  const GAS = "Not enough tQDAY to pay the network fee. Get some from the faucet and try again.";

  function walk(err, fn, depth) {
    if (err == null || depth > 5) return undefined;
    const hit = fn(err);
    if (hit !== undefined) return hit;
    if (typeof err !== "object") return undefined;
    for (const key of ["error", "info", "data", "cause", "payload"]) {
      const v = err[key];
      if (v && typeof v === "object") {
        const r = walk(v, fn, depth + 1);
        if (r !== undefined) return r;
      }
    }
    return undefined;
  }

  function selectorOf(err) {
    return walk(err, (e) => {
      if (typeof e === "string") return /^0x[0-9a-f]{8}/i.test(e) ? e.slice(0, 10).toLowerCase() : undefined;
      if (typeof e.data === "string" && /^0x[0-9a-f]{8}/i.test(e.data)) return e.data.slice(0, 10).toLowerCase();
      return undefined;
    }, 0);
  }

  function textsOf(err) {
    const out = [];
    walk(err, (e) => {
      if (typeof e === "string") out.push(e);
      else for (const k of ["reason", "shortMessage", "message"]) if (typeof e[k] === "string") out.push(e[k]);
      if (e && e.revert && e.revert.name) out.push(e.revert.name + "()");
      return undefined;
    }, 0);
    return out.join(" \n ");
  }

  function isRejected(err, text) {
    const coded = walk(err, (e) => (e && (e.code === 4001 || e.code === "ACTION_REJECTED") ? true : undefined), 0);
    return coded === true || /user (rejected|denied|cancel)|rejected by user|request rejected/i.test(text);
  }

  function codeOf(err) {
    if (err == null) return "E0";
    const sel = selectorOf(err);
    if (sel && sel !== "0x08c379a0") return sel;
    const c = walk(err, (e) => (e && typeof e.code === "string" && /^[A-Z_]{2,24}$/.test(e.code) ? e.code : undefined), 0);
    if (c) return c;
    const n = walk(err, (e) => (e && typeof e.code === "number" ? "RPC" + Math.abs(e.code) : undefined), 0);
    return n || "E1";
  }

  /// friendly(err, { deadline }) → one plain sentence or two.
  function friendly(err, ctx) {
    if (err && err.plain === true && typeof err.message === "string") return err.message;
    const text = textsOf(err);
    if (isRejected(err, text)) return REJECTED;
    if (walk(err, (e) => (e && e.code === "INSUFFICIENT_FUNDS" ? true : undefined), 0)) return GAS;

    const sel = selectorOf(err);
    for (const [name, def] of Object.entries(NAMED)) {
      const byName = new RegExp("\\b" + name + "\\b").test(text);
      if (byName || sel === def.sel) return def.low ? lowBalance(ctx) : def.text;
    }
    for (const [re, fn] of PHRASES) if (re.test(text)) return fn(ctx);

    if (/no wallet|ethereum is not defined/i.test(text)) return "No wallet found. Install MetaMask or OKX Wallet, then reload.";
    if (walk(err, (e) => (e && (e.code === "NETWORK_ERROR" || e.code === "TIMEOUT") ? true : undefined), 0))
      return "The network didn't answer. Check your connection and try again. Nothing was charged.";
    return `Something went wrong. Nothing was charged. (code ${codeOf(err)})`;
  }

  /// An Error whose message is already plain language for the user; friendly() shows it as is.
  function plain(message) { return Object.assign(new Error(message), { plain: true }); }

  return { friendly, codeOf, plain };
});

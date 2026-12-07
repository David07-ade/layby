// Layby EIP-3009 signing helper. Works in Node (require) and the browser (window.LaybySign).
// Every function takes `ethers` (v6) as its first argument, so this file has no imports.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LaybySign = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const TYPES = {
    ReceiveWithAuthorization: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
      { name: "validAfter", type: "uint256" },
      { name: "validBefore", type: "uint256" },
      { name: "nonce", type: "bytes32" },
    ],
  };

  async function addressOf(x) {
    if (typeof x === "string") return x;
    if (x && typeof x.getAddress === "function") return x.getAddress();
    if (x && x.target) return x.target;
    throw new Error("Need an address, signer or contract");
  }

  async function chainIdOf(contract) {
    const runner = contract.runner;
    const provider = (runner && runner.provider) || runner;
    const net = await provider.getNetwork();
    return net.chainId;
  }

  /// The token's EIP-712 domain: { name, version: "2", chainId, verifyingContract }.
  /// Throws before any wallet prompt if it does not match the token's DOMAIN_SEPARATOR().
  async function domainOf(ethers, token, chainId) {
    const domain = {
      name: await token.name(),
      version: "2",
      chainId: chainId != null ? BigInt(chainId) : await chainIdOf(token),
      verifyingContract: await addressOf(token),
    };
    if (typeof token.DOMAIN_SEPARATOR === "function") {
      const onchain = await token.DOMAIN_SEPARATOR();
      if (ethers.TypedDataEncoder.hashDomain(domain).toLowerCase() !== String(onchain).toLowerCase()) {
        throw new Error("This token's signing details don't match what we expected, so we stopped before asking you to sign.");
      }
    }
    return domain;
  }

  /// One typed-data payload per payment: k = 0 is the down payment, 1..count the instalments.
  /// Returns [{ k, domain, types, message }] so a UI can show "Signature k+1 of n".
  async function authTypedData(ethers, { token, buyer, layby, id, start, chainId }) {
    const domain = await domainOf(ethers, token, chainId);
    const from = await addressOf(buyer);
    const to = await addressOf(layby);
    const listing = await layby.listing(id);
    const count = Number(listing.count);
    const out = [];
    for (let k = 0; k <= count; k++) {
      const [value, [validAfter, validBefore], nonce] = await Promise.all([
        layby.amountOf(id, k),
        layby.windowOf(id, k, start),
        layby.nonceOf(id, k),
      ]);
      out.push({
        k,
        domain,
        types: TYPES,
        message: { from, to, value, validAfter, validBefore, nonce },
      });
    }
    return out;
  }

  /// Signs every payment of the plan with `buyer` (an ethers Signer). Returns Sig[] = [{ v, r, s }].
  /// `onProgress(i, n)` is called before each signature (i counts from 1).
  async function signAuths(ethers, { token, buyer, layby, id, start, chainId, onProgress }) {
    const payloads = await authTypedData(ethers, { token, buyer, layby, id, start, chainId });
    const sigs = [];
    for (let i = 0; i < payloads.length; i++) {
      if (onProgress) onProgress(i + 1, payloads.length);
      const p = payloads[i];
      const raw = await buyer.signTypedData(p.domain, p.types, p.message);
      const sig = ethers.Signature.from(raw);
      sigs.push({ v: sig.v, r: sig.r, s: sig.s });
    }
    return sigs;
  }

  return { TYPES, domainOf, authTypedData, signAuths };
});

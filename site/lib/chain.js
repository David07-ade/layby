// Read provider, wallet connection, and switching the wallet to Aevum testnet (chain 44005).
(function () {
  const cfg = () => window.LAYBY;
  let readProvider = null;
  let wallet = null; // { provider, signer, address }
  const listeners = new Set();

  function read() {
    if (!readProvider) {
      readProvider = new ethers.JsonRpcProvider(cfg().rpc, cfg().chainId, { staticNetwork: true });
    }
    return readProvider;
  }

  const hexChain = () => "0x" + Number(cfg().chainId).toString(16);

  async function ensureChain(eth) {
    const current = await eth.request({ method: "eth_chainId" });
    if (parseInt(current, 16) === Number(cfg().chainId)) return;
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexChain() }] });
    } catch (e) {
      const code = e && (e.code || (e.data && e.data.originalError && e.data.originalError.code));
      if (code !== 4902 && !/unrecognized|not added|unknown chain/i.test(String(e && e.message))) throw e;
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [{
          chainId: hexChain(),
          chainName: cfg().chainName,
          nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
          rpcUrls: [cfg().rpc],
          blockExplorerUrls: [cfg().explorer],
        }],
      });
    }
  }

  async function connect() {
    const eth = window.ethereum;
    if (!eth) throw new Error("No wallet found");
    await eth.request({ method: "eth_requestAccounts" });
    await ensureChain(eth);
    const provider = new ethers.BrowserProvider(eth, "any");
    const signer = await provider.getSigner();
    wallet = { provider, signer, address: await signer.getAddress() };
    if (!eth.__laybyBound && eth.on) {
      eth.__laybyBound = true;
      eth.on("accountsChanged", () => { wallet = null; reconnectQuietly(); });
      eth.on("chainChanged", () => { wallet = null; reconnectQuietly(); });
    }
    try { localStorage.setItem("layby.connected", "1"); } catch (_) { /* private mode */ }
    emit();
    return wallet;
  }

  // Restore a previous session without a prompt (eth_accounts never opens the wallet).
  async function reconnectQuietly() {
    const eth = window.ethereum;
    if (!eth) return emit();
    try {
      const accts = await eth.request({ method: "eth_accounts" });
      const chain = parseInt(await eth.request({ method: "eth_chainId" }), 16);
      if (accts.length && chain === Number(cfg().chainId)) {
        const provider = new ethers.BrowserProvider(eth, "any");
        const signer = await provider.getSigner();
        wallet = { provider, signer, address: await signer.getAddress() };
      } else if (accts.length) {
        wallet = { wrongChain: true, address: ethers.getAddress(accts[0]) };
      }
    } catch (_) { wallet = null; }
    emit();
  }

  function disconnect() {
    wallet = null;
    try { localStorage.removeItem("layby.connected"); } catch (_) { /* ignore */ }
    emit();
  }

  function emit() { listeners.forEach((fn) => fn(wallet)); }
  const onChange = (fn) => listeners.add(fn);
  const current = () => wallet;

  // A signer, prompting a connect if needed.
  async function signer() {
    if (!wallet || !wallet.signer) await connect();
    return wallet.signer;
  }

  window.LaybyChain = { read, connect, reconnectQuietly, disconnect, onChange, current, signer, ensureChain };
})();

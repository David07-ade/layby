// An injected EIP-1193 wallet for Playwright. The page gets a tiny window.ethereum (also announced over
// EIP-6963) whose request() calls window.__laybyWallet, exposed with page.exposeFunction; Node answers
// with an ethers Wallet. Private keys never enter the page.
import { ethers } from "ethers";
import { DEP, RPC, record, sent, wallets } from "./chain.mjs";

const CHAIN_HEX = "0x" + DEP.chainId.toString(16);

// Names for calldata, so the tx log says what each transaction was.
const iface = new ethers.Interface([
  "function list(address,uint256,uint128,uint16,uint8,uint32,uint32,uint16)",
  "function mint(address,string)",
  "function approve(address,uint256)",
  "function transfer(address,uint256)",
  "function checkoutWithAuths(uint256,uint64,(uint8,bytes32,bytes32)[])",
  "function checkout(uint256,uint64)",
  "function payNext(uint256)",
  "function cancel(uint256)",
  "function collect(uint256)",
  "function foreclose(uint256)",
  "function delist(uint256)",
  "function cancelAuthorization(address,bytes32,uint8,bytes32,bytes32)",
  "function createAccount(address,uint256)",
  "function executeBatch(address[],bytes[])",
  "function execute(address,uint256,bytes)",
  "function revokeSession(address,uint256)",
]);
export function describe(tx) {
  if (!tx.data || tx.data === "0x") return `send ${ethers.formatEther(BigInt(tx.value || 0))} tQDAY`;
  try {
    const d = iface.parseTransaction({ data: tx.data });
    const arg = d.name === "executeBatch" ? `[${d.args[1].map((x) => safeName(x)).join(", ")}]` : d.name === "execute" ? safeName(d.args[2]) : brief(d.args);
    return `${d.name}(${arg})`;
  } catch {
    return tx.data.slice(0, 10);
  }
}
function brief(args) {
  return [...args]
    .slice(0, 3)
    .map((a) => (typeof a === "bigint" ? String(a) : typeof a === "string" && a.length === 42 ? a.slice(0, 8) + "..." : typeof a === "string" && a.length > 20 ? "..." : Array.isArray(a) ? `[${a.length}]` : String(a)))
    .join(", ");
}
function safeName(data) {
  try {
    const d = iface.parseTransaction({ data });
    return d.name + (d.args.length && typeof d.args[0] === "bigint" ? `(${d.args[0]})` : "");
  } catch {
    return data.slice(0, 10);
  }
}

let rpcId = 1;
async function rpc(method, params) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method, params }) });
  return r.json();
}

/** Installs the wallet for `role` on `page`. `ctx.scenario` labels the tx log. Returns a control object. */
export async function installWallet(page, role, ctx) {
  const w = wallets[role];
  const address = w.address;
  const state = { requests: [], errors: [], chain: CHAIN_HEX, rejectNext: 0, authorized: false, signed: 0 };

  await page.exposeFunction("__laybyWallet", async (json) => {
    const { method, params = [] } = JSON.parse(json);
    state.requests.push(method);
    try {
      return JSON.stringify({ result: await handle(method, params) });
    } catch (e) {
      const err = { code: e.code && Number.isInteger(e.code) ? e.code : -32603, message: e.shortMessage || e.message || String(e), data: e.data };
      state.errors.push({ method, message: err.message });
      return JSON.stringify({ error: err });
    }
  });

  async function handle(method, params) {
    switch (method) {
      case "eth_requestAccounts":
        state.authorized = true;
        return [address];
      case "eth_accounts":
        // Like a real wallet: no accounts until this site has asked for them.
        return state.authorized ? [address] : [];
      case "eth_chainId":
        return state.chain;
      case "net_version":
        return String(DEP.chainId);
      case "wallet_requestPermissions":
        state.authorized = true;
        return [{ parentCapability: "eth_accounts", caveats: [{ type: "restrictReturnedAccounts", value: [address] }] }];
      case "wallet_getPermissions":
        if (!state.authorized) return [];
        return [{ parentCapability: "eth_accounts", caveats: [{ type: "restrictReturnedAccounts", value: [address] }] }];
      case "wallet_revokePermissions":
        state.authorized = false;
        return null;
      case "wallet_switchEthereumChain": {
        const want = String(params[0]?.chainId).toLowerCase();
        if (want !== CHAIN_HEX) throw Object.assign(new Error("Unrecognized chain ID " + want), { code: 4902 });
        state.chain = CHAIN_HEX;
        return null;
      }
      case "wallet_addEthereumChain":
        return null;
      case "eth_sendTransaction": {
        const t = params[0];
        if (t.from && t.from.toLowerCase() !== address.toLowerCase()) throw Object.assign(new Error("from is not this wallet"), { code: 4100 });
        if (state.rejectNext > 0) {
          state.rejectNext--;
          throw Object.assign(new Error("User rejected the request."), { code: 4001 });
        }
        const req = { to: t.to, data: t.data, value: t.value ? BigInt(t.value) : 0n, chainId: DEP.chainId };
        if (t.gas) req.gasLimit = BigInt(t.gas);
        const tx = await w.sendTransaction(req);
        const what = describe(t);
        sent.push({ scenario: ctx.scenario, role, what, hash: tx.hash });
        record(ctx.scenario, `${role}: ${what} (UI)`, tx.hash);
        return tx.hash;
      }
      case "eth_signTypedData_v4": {
        const [from, data] = params;
        if (String(from).toLowerCase() !== address.toLowerCase()) throw Object.assign(new Error("signer is not this wallet"), { code: 4100 });
        if (state.rejectNext > 0) {
          state.rejectNext--;
          throw Object.assign(new Error("User rejected the request."), { code: 4001 });
        }
        const td = typeof data === "string" ? JSON.parse(data) : data;
        const types = { ...td.types };
        delete types.EIP712Domain;
        state.signed++;
        return w.signTypedData(td.domain, types, td.message);
      }
      case "personal_sign": {
        const [msg] = params;
        return w.signMessage(ethers.isHexString(msg) ? ethers.getBytes(msg) : msg);
      }
      default: {
        const j = await rpc(method, params);
        if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
        return j.result;
      }
    }
  }

  await page.addInitScript(
    ({ address, uuid }) => {
      const listeners = new Map();
      const emit = (ev, arg) => (listeners.get(ev) || []).forEach((f) => { try { f(arg); } catch {} });
      const provider = {
        isLaybyE2E: true,
        async request({ method, params }) {
          const r = JSON.parse(await window.__laybyWallet(JSON.stringify({ method, params: params ?? [] })));
          if (r.error) {
            const e = new Error(r.error.message);
            e.code = r.error.code;
            if (r.error.data !== undefined) e.data = r.error.data;
            throw e;
          }
          if (method === "eth_requestAccounts") emit("connect", { chainId: await provider.request({ method: "eth_chainId" }) });
          return r.result;
        },
        on(ev, f) { listeners.set(ev, [...(listeners.get(ev) || []), f]); return provider; },
        removeListener(ev, f) { listeners.set(ev, (listeners.get(ev) || []).filter((x) => x !== f)); return provider; },
        off(ev, f) { return provider.removeListener(ev, f); },
        get selectedAddress() { return address; },
      };
      Object.defineProperty(window, "ethereum", { value: provider, configurable: true, writable: false });
      const info = Object.freeze({
        uuid,
        name: "Layby E2E Wallet",
        rdns: "info.qday.layby.e2e",
        icon: "data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#1f7a6d"/></svg>'),
      });
      const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
      window.addEventListener("eip6963:requestProvider", announce);
      announce();
    },
    { address, uuid: "6e2e0000-0000-4000-8000-" + address.slice(2, 14).toLowerCase() },
  );
  return { address, state };
}

/** Clicks through the app's connect sheet with the injected wallet. */
export async function connect(page) {
  const btn = page.getByRole("button", { name: "Connect wallet" }).first();
  await btn.waitFor({ timeout: 20_000 });
  await btn.click();
  await page.getByRole("button", { name: /Layby E2E Wallet|Browser wallet/ }).first().click();
  await page.getByRole("button", { name: "Connect wallet" }).first().waitFor({ state: "detached", timeout: 20_000 });
}

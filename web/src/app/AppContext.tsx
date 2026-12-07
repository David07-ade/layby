import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import * as Dialog from "@radix-ui/react-dialog";
import { createLiveApi } from "../lib/api/live";
import { createDemoApi, DEMO_ME } from "../lib/api/demo";
import type { Api } from "../lib/api/types";
import { aevum } from "../lib/config";
import { friendly } from "../lib/errors";
import { getWallet } from "./wagmi";
import { useToasts } from "./toasts";
import { Sheet } from "../components/Sheet";

/** ?demo=1 turns demo mode on for this tab, ?demo=0 turns it off. */
export function readDemoFlag(): boolean {
  try {
    const q = new URLSearchParams(window.location.search).get("demo");
    if (q === "1") sessionStorage.setItem("layby.demo", "1");
    if (q === "0") sessionStorage.removeItem("layby.demo");
    return sessionStorage.getItem("layby.demo") === "1";
  } catch {
    return false;
  }
}

interface AppState {
  api: Api;
  demo: boolean;
  /** Connected address on Aevum (the demo buyer in demo mode). */
  me: string | null;
  /** Connected, but the wallet is on another chain. */
  wrongChain: boolean;
  connect(): void;
  disconnect(): void;
  switchToAevum(): void;
}

const Ctx = createContext<AppState | null>(null);
export const useApp = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("AppProvider missing");
  return c;
};

const demoApi = { current: null as Api | null };
const liveApi = { current: null as Api | null };

export function AppProvider({ demo, children }: { demo: boolean; children: ReactNode }) {
  const api = useMemo(() => {
    if (demo) return (demoApi.current ??= createDemoApi());
    return (liveApi.current ??= createLiveApi(getWallet));
  }, [demo]);
  const { address, chainId, isConnected } = useAccount();
  const { connectors, connectAsync, isPending } = useConnect();
  const { disconnect: wagmiDisconnect } = useDisconnect();
  const { switchChainAsync } = useSwitchChain();
  const toasts = useToasts();
  const [open, setOpen] = useState(false);

  const wrongChain = !demo && isConnected && chainId !== aevum.id;
  const me = demo ? DEMO_ME : isConnected && !wrongChain ? (address ?? null) : null;

  const switchToAevum = useCallback(async () => {
    try {
      await switchChainAsync({ chainId: aevum.id });
    } catch (e) {
      toasts.push({ kind: "error", title: "Couldn't switch network", body: friendly(e) });
    }
  }, [switchChainAsync, toasts]);

  const pick = async (id: string) => {
    const c = connectors.find((x) => x.uid === id);
    if (!c) return;
    try {
      await connectAsync({ connector: c, chainId: aevum.id });
      setOpen(false);
    } catch (e) {
      toasts.push({ kind: "error", title: "Wallet not connected", body: friendly(e) });
    }
  };

  // EIP-6963 wallets announce themselves; the generic "Injected" entry only matters when none did.
  const named = connectors.filter((c) => c.id !== "injected");
  const shown = named.length ? named : connectors.filter(() => typeof window !== "undefined" && "ethereum" in window);

  const state: AppState = {
    api,
    demo,
    me,
    wrongChain,
    connect: () => (demo ? undefined : setOpen(true)),
    disconnect: () => wagmiDisconnect(),
    switchToAevum,
  };

  return (
    <Ctx.Provider value={state}>
      {children}
      <Sheet open={open} onOpenChange={setOpen} title="Connect a wallet" description="Layby runs on Aevum testnet. Your wallet will be asked to add it if it hasn't yet.">
        {shown.length ? (
          <ul className="grid grid-cols-1 gap-2">
            {shown.map((c) => (
              <li key={c.uid}>
                <button className="btn-quiet w-full justify-start gap-3 py-3" disabled={isPending} onClick={() => pick(c.uid)}>
                  {c.icon ? <img src={c.icon} alt="" className="h-6 w-6 rounded" /> : <span className="h-6 w-6 rounded bg-mint/40" aria-hidden />}
                  <span>{c.name === "Injected" ? "Browser wallet" : c.name}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="space-y-3">
            <p>No wallet found in this browser. Install Rabby, MetaMask or OKX Wallet, then reload this page.</p>
            <p className="text-sm text-soft">
              Just looking? <a className="link text-sea" href="/?demo=1">Open the demo</a>, which runs every screen with sample data.
            </p>
          </div>
        )}
        <Dialog.Close asChild>
          <button className="btn-quiet btn-sm mt-4">Not now</button>
        </Dialog.Close>
      </Sheet>
    </Ctx.Provider>
  );
}

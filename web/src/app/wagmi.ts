import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { getAccount, getWalletClient, switchChain } from "wagmi/actions";
import { aevum, CFG } from "../lib/config";
import { plain } from "../lib/errors";
import type { Wallet } from "../lib/api/live";

// Injected wallets only (Rabby, MetaMask, OKX and any EIP-6963 wallet). No WalletConnect: no project id,
// no third-party relay, nothing to keep secret.
export const wagmiConfig = createConfig({
  chains: [aevum],
  connectors: [injected({ shimDisconnect: true })],
  multiInjectedProviderDiscovery: true,
  transports: { [aevum.id]: http(CFG.rpc, { batch: true }) },
});

/** A wallet client on Aevum, switching (or adding) the chain first. */
export async function getWallet(): Promise<Wallet> {
  const acct = getAccount(wagmiConfig);
  if (!acct.isConnected) throw plain("Connect a wallet first.");
  if (acct.chainId !== aevum.id) await switchChain(wagmiConfig, { chainId: aevum.id });
  const w = await getWalletClient(wagmiConfig, { chainId: aevum.id });
  return w as unknown as Wallet;
}

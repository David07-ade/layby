// Deployment values, from deployments/aevum.json (verified on Blockscout, 2026-12-07).
import { defineChain, type Address } from "viem";

export const CFG = {
  chainId: 44005,
  chainName: "Aevum Testnet",
  rpc: "https://rpc-test.qday.info",
  explorer: "https://explorer-test.qday.info",
  faucet: "https://faucet.qday.info",
  token: "0x456569838f1d43009A91ebA4263147Afd7233483" as Address,
  tokenDecimals: 6,
  layby: "0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5" as Address,
  demoPass: "0x9Dc410FA7698cE593837B484f60E295612E269D3" as Address,
  accountFactory: "0x1239cc4382e2Ece1b0e72e91C31917168374Ef5e" as Address,
  entryPoint: "0x0000000071727De22E5E9d8BAf0edAc6f37da032" as Address,
  /** The collector agent's session key for smart-account plans. It only pays gas. */
  collector: "0xc8Fc6f37c6840e56B31c92Caf8893AC15471E9BB" as Address,
  /** Block the Layby contract was deployed in; event scans never start before it. */
  deployBlock: 5135744,
  feeBps: 100,
} as const;

/** 0.02 tQDAY: below this a smart account can't pay the collector's network fees for long. */
export const MIN_ACCOUNT_GAS = 20_000_000_000_000_000n;

export const aevum = defineChain({
  id: CFG.chainId,
  name: CFG.chainName,
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [CFG.rpc] } },
  blockExplorers: { default: { name: "Blockscout", url: CFG.explorer } },
  testnet: true,
});

export const txUrl = (h: string) => `${CFG.explorer}/tx/${h}`;
/** Demo fixtures pad their fake hashes with "d"; those get no explorer link. */
export const isRealTx = (h?: string | null) => !!h && !/^0xd{12}/.test(h);
export const addrUrl = (a: string) => `${CFG.explorer}/address/${a}`;

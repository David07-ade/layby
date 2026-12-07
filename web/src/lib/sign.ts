// Layby EIP-3009 signing. Ported faithfully from site/lib/sign.js to viem:
// domain { name: token.name(), version "2", chainId, verifyingContract: token }, checked against the
// token's DOMAIN_SEPARATOR() before any wallet prompt; amount / window / nonce come from the contract.
import { domainSeparator, type Address, type Hex, type TypedDataDomain } from "viem";
import { plain } from "./errors";

export const TYPES = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export const CANCEL_TYPES = {
  CancelAuthorization: [
    { name: "authorizer", type: "address" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

/** The reads signing needs. Live: viem readContract; tests: fixtures. */
export interface TokenReader {
  address: Address;
  name(): Promise<string>;
  DOMAIN_SEPARATOR?(): Promise<Hex>;
}
export interface LaybyReader {
  address: Address;
  count(id: bigint): Promise<number>;
  amountOf(id: bigint, k: number): Promise<bigint>;
  windowOf(id: bigint, k: number, start: bigint): Promise<readonly [bigint, bigint]>;
  nonceOf(id: bigint, k: number): Promise<Hex>;
}

export interface Domain extends TypedDataDomain {
  name: string;
  version: "2";
  chainId: bigint;
  verifyingContract: Address;
}

export interface AuthPayload {
  k: number;
  domain: Domain;
  types: typeof TYPES;
  primaryType: "ReceiveWithAuthorization";
  message: { from: Address; to: Address; value: bigint; validAfter: bigint; validBefore: bigint; nonce: Hex };
}

/** The token's EIP-712 domain. Throws before any wallet prompt if it doesn't match DOMAIN_SEPARATOR(). */
export async function domainOf(token: TokenReader, chainId: number | bigint): Promise<Domain> {
  const domain: Domain = {
    name: await token.name(),
    version: "2",
    chainId: BigInt(chainId),
    verifyingContract: token.address,
  };
  if (token.DOMAIN_SEPARATOR) {
    const onchain = await token.DOMAIN_SEPARATOR();
    if (domainSeparator({ domain }).toLowerCase() !== String(onchain).toLowerCase()) {
      throw plain("This token's signing details don't match what we expected, so we stopped before asking you to sign.");
    }
  }
  return domain;
}

/** One typed-data payload per payment: k = 0 is the down payment, 1..count the instalments. */
export async function authTypedData(opts: {
  token: TokenReader;
  layby: LaybyReader;
  buyer: Address;
  id: bigint;
  start: bigint;
  chainId: number | bigint;
}): Promise<AuthPayload[]> {
  const { token, layby, buyer, id, start, chainId } = opts;
  const domain = await domainOf(token, chainId);
  const count = await layby.count(id);
  const out: AuthPayload[] = [];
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
      primaryType: "ReceiveWithAuthorization",
      message: { from: buyer, to: layby.address, value, validAfter, validBefore, nonce },
    });
  }
  return out;
}

export interface Sig {
  v: number;
  r: Hex;
  s: Hex;
}

/** 65-byte signature → { v, r, s } (v normalised to 27/28), as ethers.Signature.from did. */
export function splitSig(raw: Hex): Sig {
  const hex = raw.slice(2);
  if (hex.length !== 130) throw plain("The wallet returned a signature we couldn't read. Nothing was paid.");
  const r = ("0x" + hex.slice(0, 64)) as Hex;
  const s = ("0x" + hex.slice(64, 128)) as Hex;
  let v = parseInt(hex.slice(128, 130), 16);
  if (v < 27) v += 27;
  return { v, r, s };
}

/** Signs every payment with `sign` (a wallet's signTypedData). onProgress(i, n) runs before each. */
export async function signAuths(
  opts: Parameters<typeof authTypedData>[0] & {
    sign: (p: AuthPayload) => Promise<Hex>;
    onProgress?: (i: number, n: number, p: AuthPayload) => void;
  },
): Promise<Sig[]> {
  const payloads = await authTypedData(opts);
  const sigs: Sig[] = [];
  for (let i = 0; i < payloads.length; i++) {
    opts.onProgress?.(i + 1, payloads.length, payloads[i]);
    sigs.push(splitSig(await opts.sign(payloads[i])));
  }
  return sigs;
}

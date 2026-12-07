// The new viem signing must produce exactly what the old site's ethers signing did for the same inputs.
import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { ethers } from "ethers";
import { encodeAbiParameters, keccak256, recoverTypedDataAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { authTypedData, domainOf, signAuths, splitSig, type LaybyReader, type TokenReader } from "../src/lib/sign";
import { amountOf, windowOf } from "../src/lib/schedule";

const require = createRequire(import.meta.url);
const oldSign = require("../../site/lib/sign.js");

const CHAIN = 44005;
const TOKEN = "0x456569838f1d43009A91ebA4263147Afd7233483" as Address;
const LAYBY = "0x37f9Aaf3D24B57b24cfa119BF29e324C668e4bC5" as Address;
const KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex; // well-known test key
const listing = { price: 200_000n, downBps: 2500, count: 3, interval: 120, grace: 120 };
const ID = 7n;
const START = 1_796_672_813n;

const nonce = (id: bigint, k: number) =>
  keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "uint8" }], [BigInt(CHAIN), LAYBY, id, k]));
const sepFor = (name: string) =>
  ethers.TypedDataEncoder.hashDomain({ name, version: "2", chainId: CHAIN, verifyingContract: TOKEN });

// The same contract answers, in each library's shape.
const newToken = (sep = sepFor("tUSD8")): TokenReader => ({ address: TOKEN, name: async () => "tUSD8", DOMAIN_SEPARATOR: async () => sep as Hex });
const newLayby: LaybyReader = {
  address: LAYBY,
  count: async () => listing.count,
  amountOf: async (_id, k) => amountOf(listing, k),
  windowOf: async (_id, k, start) => windowOf(listing, k, Number(start)).map(BigInt) as unknown as readonly [bigint, bigint],
  nonceOf: async (id, k) => nonce(id, k),
};
const oldToken = (sep = sepFor("tUSD8")) => ({ name: async () => "tUSD8", DOMAIN_SEPARATOR: async () => sep, getAddress: async () => TOKEN });
const oldLayby = {
  getAddress: async () => LAYBY,
  listing: async () => ({ count: BigInt(listing.count) }),
  amountOf: async (_id: bigint, k: number) => amountOf(listing, k),
  windowOf: async (_id: bigint, k: number, start: bigint) => windowOf(listing, k, Number(start)).map(BigInt),
  nonceOf: async (id: bigint, k: number) => nonce(id, k),
};

describe("sign (ported from site/lib/sign.js)", () => {
  const wallet = new ethers.Wallet(KEY);
  const account = privateKeyToAccount(KEY);

  it("builds the same typed data as the old site", async () => {
    const before = await oldSign.authTypedData(ethers, { token: oldToken(), buyer: wallet, layby: oldLayby, id: ID, start: START, chainId: CHAIN });
    const after = await authTypedData({ token: newToken(), layby: newLayby, buyer: account.address, id: ID, start: START, chainId: CHAIN });
    expect(after.length).toBe(listing.count + 1);
    expect(after.map((p) => p.k)).toEqual(before.map((p: { k: number }) => p.k));
    for (let i = 0; i < after.length; i++) {
      const o = before[i];
      const n = after[i];
      expect(n.domain).toEqual({ ...o.domain, chainId: BigInt(o.domain.chainId) });
      expect(n.types).toEqual(o.types);
      expect(n.message.from).toBe(o.message.from);
      expect(n.message.to).toBe(o.message.to);
      expect(n.message.value).toBe(BigInt(o.message.value));
      expect(n.message.validAfter).toBe(BigInt(o.message.validAfter));
      expect(n.message.validBefore).toBe(BigInt(o.message.validBefore));
      expect(n.message.nonce).toBe(o.message.nonce);
    }
    // down payment window is (0, start + 3600); instalment k opens at start + k·interval
    expect(after[0].message.validAfter).toBe(0n);
    expect(after[0].message.validBefore).toBe(START + 3600n);
    expect(after[2].message.validAfter).toBe(START + 240n);
    expect(after[3].message.value).toBe(50_000n);
  });

  it("produces byte-identical signatures for the same key", async () => {
    const before = await oldSign.signAuths(ethers, { token: oldToken(), buyer: wallet, layby: oldLayby, id: ID, start: START, chainId: CHAIN });
    const seen: number[] = [];
    const after = await signAuths({
      token: newToken(), layby: newLayby, buyer: account.address, id: ID, start: START, chainId: CHAIN,
      sign: (p) => account.signTypedData({ domain: p.domain, types: p.types, primaryType: p.primaryType, message: p.message }),
      onProgress: (i) => seen.push(i),
    });
    expect(after).toEqual(before);
    expect(seen).toEqual([1, 2, 3, 4]);
  });

  it("each signature recovers to the buyer", async () => {
    const payloads = await authTypedData({ token: newToken(), layby: newLayby, buyer: account.address, id: ID, start: START, chainId: CHAIN });
    const p = payloads[1];
    const sig = await account.signTypedData({ domain: p.domain, types: p.types, primaryType: p.primaryType, message: p.message });
    expect(await recoverTypedDataAddress({ domain: p.domain, types: p.types, primaryType: p.primaryType, message: p.message, signature: sig })).toBe(account.address);
  });

  it("stops before any prompt when the domain separator doesn't match (both versions)", async () => {
    const wrong = sepFor("Not tUSD8");
    await expect(domainOf(newToken(wrong), CHAIN)).rejects.toMatchObject({ plain: true, message: expect.stringMatching(/don't match/) });
    await expect(oldSign.domainOf(ethers, oldToken(wrong), CHAIN)).rejects.toThrow(/don't match/);
  });

  it("splitSig matches ethers.Signature.from, including v = 0/1 wallets", () => {
    const r = "0x" + "11".repeat(32);
    const s = "0x" + "22".repeat(32);
    for (const v of ["1b", "1c", "00", "01"]) {
      const raw = (r + s.slice(2) + v) as Hex;
      const e = ethers.Signature.from(raw);
      expect(splitSig(raw)).toEqual({ v: e.v, r: e.r, s: e.s });
    }
  });
});

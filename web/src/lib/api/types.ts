import type { Hex } from "viem";
import type { Listing, Plan } from "../schedule";

export interface Meta {
  name: string;
  kind: string;
}

export interface Item {
  id: number;
  listing: Listing;
  status: number;
  plan: Plan;
  meta: Meta;
  /** Wallet plan whose next instalment authorisation was cancelled in the token itself. */
  stopped: boolean;
}

export type EventName = "PlanStarted" | "Paid" | "PaidOff" | "Foreclosed" | "Cancelled";

export interface PlanEvent {
  id: number;
  name: EventName;
  tx: string;
  block: number;
  time: number;
  k: number | null;
  amount: bigint | null;
  by: string | null;
  mode: number | null;
  refund: bigint | null;
  restock: bigint | null;
}

export interface Session {
  target: string;
  selector: string;
  planId: number;
  validAfter: number;
  validUntil: number;
  usesLeft: number;
}

export interface SessionRow {
  key: string;
  planId: number;
  session: Session;
  active: boolean;
}

export interface AccountInfo {
  address: string;
  deployed: boolean;
  balance: bigint;
  gas: bigint;
  /** tUSD8 the account still owes its running plans. */
  committed: bigint;
  sessions: SessionRow[];
}

export interface MerchantInfo {
  items: Item[];
  earned: bigint;
  escrow: bigint;
  feeBps: number;
}

export interface Balance {
  token: bigint;
  gas: bigint;
}

/** Progress reporter for one user action: each signature and transaction is a visible step. */
export interface Steps {
  sign(text: string, fn: () => Promise<Hex>): Promise<Hex>;
  tx(text: string, fn: () => Promise<Hex>): Promise<{ hash: Hex }>;
  note(text: string): void;
}

export interface ListForm {
  name: string;
  kind: string;
  price: bigint;
  downBps: number;
  count: number;
  interval: number;
  grace: number;
  restockBps: number;
}

export type Progress = (i: number, n: number, text: string) => void;

export interface Api {
  mode: "live" | "demo";
  now(): Promise<number>;
  nowSync(): number;
  items(): Promise<Item[]>;
  item(id: number): Promise<Item | null>;
  events(id: number): Promise<PlanEvent[]>;
  myPlans(addrs: string[]): Promise<Item[]>;
  merchant(addr: string): Promise<MerchantInfo>;
  balance(addr: string): Promise<Balance>;
  accountAddress(owner: string): Promise<string | null>;
  account(owner: string): Promise<AccountInfo | null>;

  checkoutWallet(L: Steps, id: number, onProgress: Progress): Promise<{ start: number }>;
  checkoutAccount(L: Steps, id: number): Promise<{ start: number }>;
  payNow(L: Steps, it: Item): Promise<void>;
  cancel(L: Steps, it: Item): Promise<void>;
  stopFuture(L: Steps, it: Item): Promise<void>;
  foreclose(L: Steps, it: Item): Promise<void>;
  collect(L: Steps, it: Item): Promise<void>;
  delist(L: Steps, id: number): Promise<void>;
  mintAndList(L: Steps, f: ListForm): Promise<void>;
  createAccount(L: Steps): Promise<void>;
  fundAccount(L: Steps, address: string, amount: bigint): Promise<void>;
  fundGas(L: Steps, address: string, wei: bigint): Promise<void>;
  revokeSession(L: Steps, address: string, key: string, planId: number): Promise<void>;
}

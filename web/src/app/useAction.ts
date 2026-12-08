import { useCallback, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Hex } from "viem";
import { useApp } from "./AppContext";
import { useToasts } from "./toasts";
import { friendly, plain, type ErrCtx } from "../lib/errors";
import { publicClient } from "../lib/api/live";
import type { Steps } from "../lib/api/types";

export interface Step {
  kind: "sign" | "tx" | "note";
  text: string;
  state: "active" | "done" | "failed";
  hash?: string;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
  txs: { text: string; hash: string }[];
}

/**
 * Runs one user action: every signature and transaction becomes a visible step, each transaction gets a
 * pending → confirmed toast with an explorer link, and failures become one plain sentence.
 */
export function useAction() {
  const { api } = useApp();
  const toasts = useToasts();
  const qc = useQueryClient();
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stepsRef = useRef<Step[]>([]);

  const set = (next: Step[]) => {
    stepsRef.current = next;
    setSteps(next);
  };
  const add = (s: Step) => {
    set([...stepsRef.current, s]);
    return stepsRef.current.length - 1;
  };
  const patch = (i: number, p: Partial<Step>) => set(stepsRef.current.map((s, j) => (j === i ? { ...s, ...p } : s)));

  // Refetch in the background: the action is finished once its receipt is in, and a slow or failing refetch
  // (a network blip) must never keep the button busy.
  const refresh = () => {
    qc.invalidateQueries().catch(() => undefined);
  };

  const run = useCallback(
    async (fn: (L: Steps) => Promise<unknown>, opts: { done?: string; ctx?: () => ErrCtx } = {}): Promise<ActionResult> => {
      set([]);
      setError(null);
      setBusy(true);
      const txs: { text: string; hash: string }[] = [];
      const L: Steps = {
        async sign(text, f) {
          const i = add({ kind: "sign", text, state: "active" });
          try {
            const sig = await f();
            patch(i, { state: "done" });
            return sig;
          } catch (e) {
            patch(i, { state: "failed" });
            throw e;
          }
        },
        async tx(text, f) {
          const i = add({ kind: "tx", text, state: "active" });
          const tid = toasts.push({ kind: "pending", title: "Waiting for your wallet", body: text });
          try {
            const hash = (await f()) as Hex;
            patch(i, { hash });
            toasts.update(tid, { title: "Sent. Waiting for the network", tx: hash });
            if (api.mode === "live") {
              const rc = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
              if (rc.status !== "success") throw plain("The network rejected this transaction. Your tUSD8 didn't move.");
            } else {
              await new Promise((r) => setTimeout(r, 500));
            }
            patch(i, { state: "done" });
            toasts.update(tid, { kind: "ok", title: "Confirmed", body: text });
            txs.push({ text, hash });
            return { hash };
          } catch (e) {
            patch(i, { state: "failed" });
            toasts.dismiss(tid);
            throw e;
          }
        },
        note(text) {
          add({ kind: "note", text, state: "done" });
          toasts.push({ kind: "info", title: text });
        },
      };
      try {
        await fn(L);
        if (opts.done) toasts.push({ kind: "ok", title: opts.done });
        refresh();
        return { ok: true, txs };
      } catch (e) {
        const msg = friendly(e, opts.ctx?.());
        setError(msg);
        toasts.push({ kind: "error", title: "Not done", body: msg });
        refresh();
        return { ok: false, error: msg, txs };
      } finally {
        setBusy(false);
      }
    },
    [api, qc, toasts],
  );

  const reset = () => {
    set([]);
    setError(null);
  };
  return { run, steps, busy, error, reset };
}

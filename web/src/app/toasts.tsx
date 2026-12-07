import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { txUrl, isRealTx } from "../lib/config";

export type ToastKind = "pending" | "ok" | "error" | "info";
export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  body?: string;
  tx?: string;
}

interface ToastApi {
  push(t: Omit<Toast, "id">): number;
  update(id: number, t: Partial<Omit<Toast, "id">>): void;
  dismiss(id: number): void;
}

const Ctx = createContext<ToastApi | null>(null);
export const useToasts = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("ToastProvider missing");
  return c;
};

const ICON: Record<ToastKind, ReactNode> = {
  pending: <span className="block h-4 w-4 rounded-full border-2 border-sea/30 border-t-sea animate-spin" aria-hidden />,
  ok: (
    <svg viewBox="0 0 20 20" className="h-4 w-4 text-sea" aria-hidden>
      <path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  error: (
    <svg viewBox="0 0 20 20" className="h-4 w-4 text-brick" aria-hidden>
      <path d="M10 5v6M10 14.5v.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  ),
  info: <span className="block h-2 w-2 rounded-full bg-sea" aria-hidden />,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const seq = useRef(1);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    setList((l) => l.filter((t) => t.id !== id));
    const tm = timers.current.get(id);
    if (tm) window.clearTimeout(tm);
    timers.current.delete(id);
  }, []);
  const schedule = useCallback(
    (id: number, kind: ToastKind) => {
      const old = timers.current.get(id);
      if (old) window.clearTimeout(old);
      if (kind === "pending") return;
      timers.current.set(id, window.setTimeout(() => dismiss(id), kind === "error" ? 9000 : 6000));
    },
    [dismiss],
  );
  const api = useMemo<ToastApi>(
    () => ({
      push(t) {
        const id = seq.current++;
        setList((l) => [...l.slice(-3), { ...t, id }]);
        schedule(id, t.kind);
        return id;
      },
      update(id, t) {
        setList((l) => l.map((x) => (x.id === id ? { ...x, ...t } : x)));
        if (t.kind) schedule(id, t.kind);
      },
      dismiss,
    }),
    [dismiss, schedule],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-3 md:bottom-6 md:right-6 md:left-auto md:items-end" role="region" aria-label="Notifications">
        <AnimatePresence initial={false}>
          {list.map((t) => (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, transition: { duration: 0.15 } }}
              className="pointer-events-auto card flex w-full max-w-sm items-start gap-3 px-4 py-3"
              role={t.kind === "error" ? "alert" : "status"}
            >
              <div className="mt-1 shrink-0">{ICON[t.kind]}</div>
              <div className="min-w-0 flex-1">
                <p className="font-display font-semibold leading-snug">{t.title}</p>
                {t.body && <p className="mt-0.5 text-sm text-soft">{t.body}</p>}
                {t.tx && isRealTx(t.tx) && (
                  <a className="link mt-1 inline-block text-sm text-sea" href={txUrl(t.tx)} target="_blank" rel="noreferrer">
                    View on explorer
                  </a>
                )}
              </div>
              <button className="-mr-1 shrink-0 rounded p-1 text-soft hover:text-ink" onClick={() => dismiss(t.id)} aria-label="Dismiss">
                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
                  <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}

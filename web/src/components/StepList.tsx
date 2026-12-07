import { AnimatePresence, motion } from "framer-motion";
import type { Step } from "../app/useAction";
import { TxLink } from "./ui";

/** The live log of one action: what's being signed or sent, and what's done. */
export function StepList({ steps, error }: { steps: Step[]; error?: string | null }) {
  if (!steps.length && !error) return null;
  return (
    <div className="mt-4 space-y-2" aria-live="polite">
      <ol className="space-y-2">
        <AnimatePresence initial={false}>
          {steps.map((s, i) => (
            <motion.li key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="flex items-start gap-2.5 text-sm">
              <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center">
                {s.state === "active" ? (
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-sea/25 border-t-sea" aria-label="In progress" />
                ) : s.state === "failed" ? (
                  <span className="h-2.5 w-2.5 rounded-full bg-brick" aria-label="Failed" />
                ) : (
                  <svg viewBox="0 0 20 20" className="h-4 w-4 text-sea" aria-label="Done">
                    <path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </span>
              <span className="min-w-0 flex-1">
                {s.kind === "sign" ? "Sign: " : s.kind === "tx" ? "" : ""}
                {s.text}
                {s.hash && (
                  <>
                    {" "}
                    <TxLink h={s.hash}>transaction</TxLink>
                  </>
                )}
              </span>
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
      {error && (
        <p className="rounded-md bg-brick/10 px-3 py-2 text-sm font-bold text-brick" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

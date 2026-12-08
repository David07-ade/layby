import { useId, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

export interface AccordionItem {
  q: string;
  a: ReactNode;
}

/** Questions that open one at a time. Each header is a real button with aria-expanded. */
export function Accordion({ items, first = -1 }: { items: AccordionItem[]; first?: number }) {
  const [open, setOpen] = useState(first);
  const reduce = useReducedMotion();
  const base = useId();
  return (
    <div className="divide-y divide-line/10 border-y border-line/10">
      {items.map((x, i) => {
        const on = open === i;
        const id = `${base}-${i}`;
        return (
          <div key={x.q}>
            <h3 className="m-0">
              <button
                id={`${id}-h`}
                className="flex min-h-[56px] w-full items-center justify-between gap-4 py-4 text-left font-display text-lg font-semibold"
                aria-expanded={on}
                aria-controls={`${id}-p`}
                onClick={() => setOpen(on ? -1 : i)}
              >
                <span>{x.q}</span>
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line/15 transition-transform duration-200 ${on ? "rotate-45 bg-sea text-onsea" : ""}`} aria-hidden>
                  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5">
                    <path d="M8 2v12M2 8h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </span>
              </button>
            </h3>
            <AnimatePresence initial={false}>
              {on && (
                <motion.div
                  id={`${id}-p`}
                  role="region"
                  aria-labelledby={`${id}-h`}
                  initial={reduce ? false : { height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
                  transition={{ duration: 0.25, ease: [0.2, 0.7, 0.2, 1] }}
                  className="overflow-hidden"
                >
                  <div className="prose-doc max-w-prose pb-5 text-soft sm:pr-12">{x.a}</div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}

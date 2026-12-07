import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import type { ReactNode } from "react";

/** A dialog that is a bottom sheet on phones and a centred panel on wider screens. */
export function Sheet(props: {
  open: boolean;
  onOpenChange(v: boolean): void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  wide?: boolean;
  /** Block closing (e.g. while signatures are in progress). */
  locked?: boolean;
}) {
  const { open, onOpenChange, title, description, children, wide, locked } = props;
  return (
    <Dialog.Root open={open} onOpenChange={(v) => (!locked || v ? onOpenChange(v) : undefined)}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div className="fixed inset-0 z-50 bg-[rgb(7_28_26/0.45)] backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            </Dialog.Overlay>
            <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6 pointer-events-none">
              <Dialog.Content asChild forceMount onEscapeKeyDown={(e) => locked && e.preventDefault()} onPointerDownOutside={(e) => locked && e.preventDefault()}>
                <motion.div
                  className={`pointer-events-auto w-full ${wide ? "md:max-w-xl" : "md:max-w-md"} max-h-[88vh] overflow-y-auto rounded-t-xl md:rounded-xl bg-surface p-5 pb-7 md:p-6 shadow-lift border border-line/10`}
                  initial={{ y: 40, opacity: 0 }}
                  animate={{ y: 0, opacity: 1, transition: { type: "spring", damping: 28, stiffness: 320 } }}
                  exit={{ y: 30, opacity: 0, transition: { duration: 0.15 } }}
                >
                  <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line/20 md:hidden" aria-hidden />
                  <Dialog.Title className="font-display text-xl font-semibold">{title}</Dialog.Title>
                  {description ? <Dialog.Description className="mt-1.5 text-soft">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
                  <div className="mt-4">{children}</div>
                </motion.div>
              </Dialog.Content>
            </div>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

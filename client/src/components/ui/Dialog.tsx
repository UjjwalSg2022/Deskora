import { X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { Dialog as Radix } from 'radix-ui';
import type { ReactNode } from 'react';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  /** `drawer` slides in from a side and uses the full height. */
  look?: 'dialog' | 'drawer' | 'menu';
  children: ReactNode;
}

const LOOKS = {
  dialog: {
    className:
      'rounded-card inset-x-4 top-[10dvh] mx-auto max-h-[80dvh] max-w-lg p-5 sm:inset-x-6 sm:p-6',
    hidden: { opacity: 0, y: 8 },
  },
  drawer: {
    className: 'inset-y-0 right-0 w-[min(24rem,100vw)] p-5',
    hidden: { opacity: 0, x: 32 },
  },
  menu: {
    className: 'inset-y-0 left-0 w-[min(17rem,85vw)] p-3',
    hidden: { opacity: 0, x: -32 },
  },
};

/** Radix keeps the focus inside, closes on Escape, and gives the focus back afterwards. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  look = 'dialog',
  children,
}: DialogProps) {
  const { className, hidden } = LOOKS[look];
  return (
    <Radix.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <AnimatePresence>
        {open && (
          <Radix.Portal forceMount>
            <Radix.Overlay forceMount asChild>
              <m.div
                className="bg-ink/35 fixed inset-0 z-40"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
              />
            </Radix.Overlay>
            <Radix.Content
              forceMount
              asChild
              {...(description ? {} : { 'aria-describedby': undefined })}
            >
              <m.div
                className={`bg-surface shadow-overlay fixed z-50 overflow-y-auto ${className}`}
                initial={hidden}
                animate={{ opacity: 1, x: 0, y: 0 }}
                exit={hidden}
                transition={{ duration: 0.18, ease: 'easeOut' }}
              >
                <div className="mb-4 flex items-start justify-between gap-4">
                  <div>
                    <Radix.Title className="text-base font-semibold">{title}</Radix.Title>
                    {description && (
                      <Radix.Description className="text-ink-muted mt-1 leading-5">
                        {description}
                      </Radix.Description>
                    )}
                  </div>
                  <Radix.Close
                    aria-label="Close"
                    className="text-ink-muted hover:bg-neutral-soft rounded-control -mt-1 -mr-1 grid size-8 shrink-0 cursor-pointer place-items-center"
                  >
                    <X aria-hidden className="size-4" />
                  </Radix.Close>
                </div>
                {children}
              </m.div>
            </Radix.Content>
          </Radix.Portal>
        )}
      </AnimatePresence>
    </Radix.Root>
  );
}

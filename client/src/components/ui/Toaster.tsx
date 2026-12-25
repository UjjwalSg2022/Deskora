import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { useEffect } from 'react';
import { useAppDispatch, useAppSelector } from '../../hooks/store';
import { toastDismissed, type Toast } from './toast-slice';

const VISIBLE_MS = 6000;

function ToastCard({ toast }: { toast: Toast }) {
  const dispatch = useAppDispatch();
  const isError = toast.tone === 'error';
  useEffect(() => {
    const timer = setTimeout(() => dispatch(toastDismissed(toast.id)), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [dispatch, toast.id]);

  return (
    <m.li
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="rounded-card border-line bg-surface shadow-overlay pointer-events-auto flex items-start gap-2.5 border p-3"
    >
      {isError ? (
        <CircleAlert aria-hidden className="text-danger mt-0.5 size-4 shrink-0" />
      ) : (
        <CircleCheck aria-hidden className="text-success mt-0.5 size-4 shrink-0" />
      )}
      <p className="min-w-0 flex-1 leading-5">{toast.message}</p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => dispatch(toastDismissed(toast.id))}
        className="text-ink-muted hover:text-ink rounded-control cursor-pointer"
      >
        <X aria-hidden className="size-4" />
      </button>
    </m.li>
  );
}

/** The live region is always on the page, because screen readers ignore one that appears late. */
export function Toaster() {
  const toasts = useAppSelector((state) => state.toasts);
  return (
    <ol
      aria-live="polite"
      aria-label="Messages"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-60 flex flex-col gap-2 sm:left-auto sm:w-88"
    >
      <AnimatePresence>
        {toasts.map((toast) => (
          <ToastCard key={toast.id} toast={toast} />
        ))}
      </AnimatePresence>
    </ol>
  );
}

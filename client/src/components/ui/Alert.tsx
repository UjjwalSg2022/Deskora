import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

const TONES = {
  danger: { className: 'bg-danger-soft text-danger', Icon: CircleAlert },
  warning: { className: 'bg-warning-soft text-warning', Icon: TriangleAlert },
  success: { className: 'bg-success-soft text-success', Icon: CircleCheck },
  info: { className: 'bg-info-soft text-info', Icon: Info },
};

/** A message inside the page. Errors interrupt a screen reader, the rest waits its turn. */
export function Alert({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  const { className, Icon } = TONES[tone];
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`rounded-control flex gap-2.5 px-3 py-2.5 leading-5 ${className}`}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

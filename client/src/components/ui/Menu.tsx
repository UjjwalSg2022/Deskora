import { Check } from 'lucide-react';
import { DropdownMenu as Radix } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';

interface MenuProps {
  /** One button. It gets the behaviour of a menu button. */
  trigger: ReactNode;
  align?: 'start' | 'end';
  children: ReactNode;
}

export function Menu({ trigger, align = 'start', children }: MenuProps) {
  return (
    <Radix.Root>
      <Radix.Trigger asChild>{trigger}</Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          align={align}
          sideOffset={6}
          collisionPadding={8}
          className="rounded-card border-line bg-surface shadow-overlay z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-48 overflow-y-auto border p-1"
        >
          {children}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

const itemClass =
  'rounded-control data-highlighted:bg-neutral-soft flex min-h-8 cursor-pointer items-center gap-2 px-2 py-1 ' +
  'outline-none select-none data-disabled:cursor-not-allowed data-disabled:opacity-60';

export function MenuItem({
  tone = 'default',
  ...props
}: ComponentProps<typeof Radix.Item> & { tone?: 'default' | 'danger' }) {
  return (
    <Radix.Item {...props} className={`${itemClass} ${tone === 'danger' ? 'text-danger' : ''}`} />
  );
}

/** Stays open, so several can be chosen in one go. */
export function MenuCheckbox({ children, ...props }: ComponentProps<typeof Radix.CheckboxItem>) {
  return (
    <Radix.CheckboxItem
      {...props}
      onSelect={(event) => event.preventDefault()}
      className={itemClass}
    >
      <span
        aria-hidden
        className="border-line-strong text-accent grid size-4 place-items-center rounded-sm border"
      >
        <Radix.ItemIndicator>
          <Check className="size-3.5" strokeWidth={3} />
        </Radix.ItemIndicator>
      </span>
      {children}
    </Radix.CheckboxItem>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <Radix.Label className="text-ink-muted px-2 py-1.5 text-xs">{children}</Radix.Label>;
}

export function MenuSeparator() {
  return <Radix.Separator className="bg-line -mx-1 my-1 h-px" />;
}

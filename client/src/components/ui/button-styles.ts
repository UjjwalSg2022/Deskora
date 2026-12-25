const VARIANTS = {
  primary: 'bg-accent text-white hover:bg-accent-hover',
  secondary: 'border border-line bg-surface text-ink hover:bg-canvas',
  ghost: 'text-ink-muted hover:bg-neutral-soft hover:text-ink',
  danger: 'bg-danger text-white hover:bg-danger-hover',
};
const SIZES = { md: 'h-9 px-3', sm: 'h-8 px-2.5 text-[13px]', icon: 'size-8' };

export interface ButtonLook {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
}

/** Also for links that look like buttons. */
export const buttonClass = ({ variant = 'primary', size = 'md' }: ButtonLook = {}) =>
  'rounded-control inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 ' +
  'font-medium whitespace-nowrap transition-colors duration-150 ' +
  `disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[variant]} ${SIZES[size]}`;

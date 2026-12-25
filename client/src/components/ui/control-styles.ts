const base =
  'rounded-control border-line-strong bg-surface placeholder:text-ink-muted border ' +
  'aria-invalid:border-danger disabled:bg-canvas disabled:text-ink-muted ' +
  'focus-visible:outline-accent focus-visible:outline-2 focus-visible:-outline-offset-1';

export const inputClass = `${base} block h-9 w-full px-3`;
/** Text in a native select starts a little further in, so it gets less padding. */
export const selectClass = `${base} block h-9 w-full px-2`;
/** For a select in a row of filters, which is as wide as its longest option. */
export const inlineSelectClass = `${base} h-9 w-auto px-2`;
export const searchClass = `${base} block h-9 w-full pr-3 pl-8`;
export const passwordClass = `${base} block h-9 w-full pr-10 pl-3`;
export const textAreaClass = `${base} block w-full px-3 py-2 leading-6`;

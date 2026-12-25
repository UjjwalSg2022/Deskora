/** Keeps its height when nobody types, so the page does not jump. */
export function TypingLine({ texts }: { texts: string[] }) {
  const text = texts.length > 2 ? 'Several people are typing' : texts.join(', ');
  return <p className="text-ink-muted h-7 truncate pt-1.5 text-xs">{text && `${text}…`}</p>;
}

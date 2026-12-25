/** Initials only. Always stands next to the name, so screen readers skip it. */
export function Avatar({ name }: { name: string }) {
  const words = name.trim().split(/\s+/);
  const initials = [words[0], words.length > 1 ? words.at(-1) : undefined]
    .map((word) => [...(word ?? '')][0] ?? '')
    .join('');
  return (
    <span
      aria-hidden
      className="bg-accent-soft text-accent grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-semibold uppercase"
    >
      {initials}
    </span>
  );
}

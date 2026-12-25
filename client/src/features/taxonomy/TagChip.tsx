import type { Tag, TagColor } from '@deskora/shared';

// Written out in full, because Tailwind only finds whole class names.
const DOTS: Record<TagColor, string> = {
  gray: 'bg-tag-gray',
  red: 'bg-tag-red',
  orange: 'bg-tag-orange',
  yellow: 'bg-tag-yellow',
  green: 'bg-tag-green',
  teal: 'bg-tag-teal',
  blue: 'bg-tag-blue',
  violet: 'bg-tag-violet',
};

export function TagDot({ color }: { color: TagColor }) {
  return <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOTS[color]}`} />;
}

export function TagChip({ tag }: { tag: Tag }) {
  return (
    <span className="border-line text-ink-muted inline-flex h-5.5 max-w-40 items-center gap-1.5 rounded-full border px-2 text-xs">
      <TagDot color={tag.color} />
      <span className="truncate">{tag.name}</span>
    </span>
  );
}

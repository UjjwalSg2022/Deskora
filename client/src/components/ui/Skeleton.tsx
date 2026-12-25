/** Grey rows in the shape of the list that is loading. */
export function SkeletonRows({ rows = 6, label }: { rows?: number; label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-line divide-y">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-4 px-4 py-3.5">
          <div className="bg-neutral-soft h-4 w-12 animate-pulse rounded" />
          <div className="bg-neutral-soft h-4 flex-1 animate-pulse rounded" />
          <div className="bg-neutral-soft h-4 w-24 animate-pulse rounded" />
        </div>
      ))}
    </div>
  );
}

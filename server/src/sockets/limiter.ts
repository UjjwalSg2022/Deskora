/**
 * Counts in this process, for things that are too frequent to ask Redis about. Returns
 * false once a key has used up its share of the current window.
 */
export function createLimiter({ windowMs, limit }: { windowMs: number; limit: number }) {
  const counts = new Map<string, number>();
  let windowEnd = 0;
  return (key = ''): boolean => {
    const now = performance.now();
    if (now >= windowEnd) {
      counts.clear();
      windowEnd = now + windowMs;
    }
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= limit;
  };
}

import type { RatingScore } from '@deskora/shared';
import { Star } from 'lucide-react';

/** The number stands next to the stars, so nobody has to count them. */
export function Stars({ score }: { score: RatingScore }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="text-warning flex gap-0.5">
        {[1, 2, 3, 4, 5].map((value) => (
          <Star key={value} className="size-4" fill={value <= score ? 'currentColor' : 'none'} />
        ))}
      </span>
      <span className="font-medium">{score} out of 5</span>
    </span>
  );
}

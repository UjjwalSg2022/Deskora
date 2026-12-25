import type { ArticleSummary } from '@deskora/shared';
import { CircleCheck, Lock, PencilLine } from 'lucide-react';
import { Pill } from '../../components/ui/Pill';

/** Whether an article is ready, and who can read it then. */
export function ArticleBadges({ article }: { article: ArticleSummary }) {
  const isPublished = article.status === 'published';
  return (
    <span className="flex flex-wrap gap-1.5">
      <Pill tone={isPublished ? 'success' : 'neutral'}>
        {isPublished ? (
          <CircleCheck aria-hidden className="size-3.5" />
        ) : (
          <PencilLine aria-hidden className="size-3.5" />
        )}
        {isPublished ? 'Published' : 'Draft'}
      </Pill>
      {article.visibility === 'internal' && (
        <Pill tone="warning">
          <Lock aria-hidden className="size-3.5" />
          Team only
        </Pill>
      )}
    </span>
  );
}

import type { ApiPage } from '@deskora/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './Button';

interface PaginationProps {
  meta: ApiPage<unknown>['meta'];
  /** What is counted, such as "tickets". */
  noun: string;
  onPage: (page: number) => void;
}

export function Pagination({ meta, noun, onPage }: PaginationProps) {
  const { page, limit, total, totalPages } = meta;
  if (total === 0) return null;
  const first = (page - 1) * limit + 1;
  return (
    <nav
      aria-label="Pages"
      className="text-ink-muted flex items-center justify-between gap-4 px-1 py-3"
    >
      <p className="tabular-nums">
        {first} to {Math.min(page * limit, total)} of {total} {noun}
      </p>
      {totalPages > 1 && (
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft aria-hidden className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next page"
            disabled={page >= totalPages}
            onClick={() => onPage(page + 1)}
          >
            <ChevronRight aria-hidden className="size-4" />
          </Button>
        </div>
      )}
    </nav>
  );
}

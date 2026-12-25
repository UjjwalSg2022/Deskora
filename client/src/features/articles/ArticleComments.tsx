import { Section } from '../../components/shared/Page';
import { ErrorState, Splash } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { formatDate } from '../../utils/format';
import { useListArticleCommentsInfiniteQuery } from './article-api';

/** What readers wrote after they said that the article did not help. */
export function ArticleComments({ articleId }: { articleId: string }) {
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useListArticleCommentsInfiniteQuery(articleId);
  const comments = data?.pages.flatMap((page) => page.data);
  return (
    <div className="mt-8">
      <Section title="What readers missed" description="From people for whom this did not help.">
        {!comments &&
          (error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />)}
        {comments?.length === 0 && <p className="text-ink-muted">Nobody wrote a comment.</p>}
        <ul className="divide-line -my-3 divide-y">
          {comments?.map(({ id, comment, createdAt }) => (
            <li key={id} className="py-3">
              <p className="leading-6 wrap-anywhere whitespace-pre-wrap">{comment}</p>
              <p className="text-ink-muted mt-1 text-xs">{formatDate(createdAt)}</p>
            </li>
          ))}
        </ul>
        {hasNextPage && (
          <Button
            variant="secondary"
            size="sm"
            className="mt-6"
            busy={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            Show earlier comments
          </Button>
        )}
      </Section>
    </div>
  );
}

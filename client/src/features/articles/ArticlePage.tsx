import type { Article } from '@deskora/shared';
import { ArrowLeft, ExternalLink, FileQuestion, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { EmptyState, ErrorState, Splash } from '../../components/shared/states';
import { TextLink } from '../../components/shared/TextLink';
import { Button } from '../../components/ui/Button';
import { buttonClass } from '../../components/ui/button-styles';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { useTitle } from '../../hooks/use-title';
import { useToast } from '../../hooks/use-toast';
import { hasCode } from '../../services/api-error';
import { formatDate, plural } from '../../utils/format';
import { Markdown } from '../conversations/Markdown';
import { useWorkspace } from '../workspace/workspace-context';
import {
  useDeleteArticleMutation,
  useGetArticleQuery,
  useSetPublishedMutation,
} from './article-api';
import { ArticleComments } from './ArticleComments';
import { ArticleBadges } from './article-badges';

export function ArticlePage() {
  const { articleId = '' } = useParams();
  const { to } = useWorkspace();
  const { currentData: article, error, refetch } = useGetArticleQuery(articleId);
  if (hasCode(error, 'NOT_FOUND')) {
    return (
      <EmptyState
        icon={FileQuestion}
        title="You cannot see this article"
        description="It does not exist, was deleted, or is not published yet."
        action={<TextLink to={to('articles')}>Back to the articles</TextLink>}
      />
    );
  }
  if (article) return <Reader key={article.id} article={article} />;
  return error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />;
}

function Reader({ article }: { article: Article }) {
  const { id, title, body, category, updatedAt, viewCount, notHelpfulCount } = article;
  const { can, to, workspace } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const [setPublished, { isLoading }] = useSetPublishedMutation();
  const [remove] = useDeleteArticleMutation();
  const [asking, setAsking] = useState(false);
  useTitle(title);
  const isPublished = article.status === 'published';
  const isPublic = isPublished && article.visibility === 'public';

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
      <Link
        to={to('articles')}
        className="text-ink-muted hover:text-ink mb-3 inline-flex items-center gap-1.5"
      >
        <ArrowLeft aria-hidden className="size-4" />
        Articles
      </Link>
      <header className="border-line mb-6 border-b pb-5">
        <h1 className="text-2xl leading-8 font-semibold tracking-tight break-words">{title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <ArticleBadges article={article} />
          <span className="text-ink-muted">
            {category.name} · changed {formatDate(updatedAt)} · {plural(viewCount, 'view')}
          </span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {can('articles.manage') && (
            <>
              <Button
                size="sm"
                variant={isPublished ? 'secondary' : 'primary'}
                busy={isLoading}
                onClick={() =>
                  void setPublished({ id, published: !isPublished })
                    .unwrap()
                    .then(() =>
                      toast.success(isPublished ? 'It is a draft again.' : 'Article published.'),
                    )
                    .catch(toast.error)
                }
              >
                {isPublished ? 'Back to draft' : 'Publish'}
              </Button>
              <Link
                to={to(`articles/${id}/edit`)}
                className={buttonClass({ variant: 'secondary', size: 'sm' })}
              >
                <Pencil aria-hidden className="size-3.5" />
                Edit
              </Link>
            </>
          )}
          {isPublic && (
            <a
              href={`/portal/${workspace.slug}/articles/${encodeURIComponent(article.slug)}`}
              target="_blank"
              rel="noreferrer"
              className={buttonClass({ variant: 'secondary', size: 'sm' })}
            >
              <ExternalLink aria-hidden className="size-3.5" />
              Open in the help center
            </a>
          )}
          {can('articles.manage') && (
            <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
              Delete
            </Button>
          )}
        </div>
      </header>
      <Markdown look="article">{body}</Markdown>
      {can('articles.manage') && notHelpfulCount > 0 && <ArticleComments articleId={id} />}
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        title="Delete this article?"
        description="Links to it stop working. This cannot be undone. To hide it for a while, make it a draft."
        confirmLabel="Delete article"
        onConfirm={async () => {
          await remove(id).unwrap();
          toast.success('Article deleted.');
          await navigate(to('articles'), { replace: true });
        }}
      />
    </div>
  );
}

import { ARTICLE_STATUSES, type ArticleStatus } from '@deskora/shared';
import { BookOpen, ExternalLink, FolderCog, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Card, Page } from '../../components/shared/Page';
import { EmptyState, ErrorState } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { buttonClass } from '../../components/ui/button-styles';
import { inlineSelectClass, searchClass } from '../../components/ui/control-styles';
import { Dialog } from '../../components/ui/Dialog';
import { Pagination } from '../../components/ui/Pagination';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { cellClass, headCellClass, rowClass, tableClass } from '../../components/ui/table-styles';
import { useDebounced } from '../../hooks/use-debounced';
import { formatDate } from '../../utils/format';
import { useWorkspace } from '../workspace/workspace-context';
import { useListArticleCategoriesQuery, useListArticlesQuery } from './article-api';
import { ArticleBadges } from './article-badges';
import { ArticleCategories } from './ArticleCategories';

export function ArticlesPage() {
  const { can, to, workspace } = useWorkspace();
  const canManage = can('articles.manage');
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const [status, setStatus] = useState<ArticleStatus | ''>('');
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(1);
  const [editingCategories, setEditingCategories] = useState(false);
  const { data: categories = [] } = useListArticleCategoriesQuery();
  const { data, error, isFetching, refetch } = useListArticlesQuery({
    q: search.length > 1 ? search : undefined,
    status: status || undefined,
    categoryId: categoryId || undefined,
    page,
  });
  const filtered = search !== '' || status !== '' || categoryId !== '';

  return (
    <Page
      title="Articles"
      description="Answers that customers find in your help center, and notes for your team."
      actions={
        <>
          <a
            href={`/portal/${workspace.slug}`}
            target="_blank"
            rel="noreferrer"
            className={buttonClass({ variant: 'secondary' })}
          >
            <ExternalLink aria-hidden className="size-4" />
            Help center
          </a>
          {canManage && (
            <>
              <Button variant="secondary" onClick={() => setEditingCategories(true)}>
                <FolderCog aria-hidden className="size-4" />
                Categories
              </Button>
              <Link to={to('articles/new')} className={buttonClass()}>
                <Plus aria-hidden className="size-4" />
                New article
              </Link>
            </>
          )}
        </>
      }
    >
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search
            aria-hidden
            className="text-ink-muted pointer-events-none absolute top-2.5 left-2.5 size-4"
          />
          <input
            type="search"
            aria-label="Search articles"
            placeholder="Words in an article"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setPage(1);
            }}
            className={searchClass}
          />
        </div>
        <select
          aria-label="Category"
          value={categoryId}
          onChange={(event) => {
            setCategoryId(event.target.value);
            setPage(1);
          }}
          className={inlineSelectClass}
        >
          <option value="">Any category</option>
          {categories.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        {canManage && (
          <select
            aria-label="Status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as ArticleStatus | '');
              setPage(1);
            }}
            className={inlineSelectClass}
          >
            <option value="">Any status</option>
            {ARTICLE_STATUSES.map((value) => (
              <option key={value} value={value}>
                {value === 'draft' ? 'Drafts' : 'Published'}
              </option>
            ))}
          </select>
        )}
      </div>

      <Card>
        {!data &&
          (error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <SkeletonRows label="Loading articles" />
          ))}
        {data?.data.length === 0 && (
          <EmptyState
            icon={BookOpen}
            title={filtered ? 'Nothing matches' : 'No articles yet'}
            description={
              filtered
                ? 'Search looks for whole words.'
                : canManage
                  ? 'Write down what customers often ask, and they find the answer themselves.'
                  : 'Articles appear here when an admin publishes them.'
            }
          />
        )}
        {data && data.data.length > 0 && (
          <table aria-busy={isFetching} className={tableClass}>
            <thead>
              <tr>
                <th className={headCellClass}>Title</th>
                <th className={`${headCellClass} hidden sm:table-cell`}>Status</th>
                <th className={`${headCellClass} hidden md:table-cell`}>Views</th>
                <th className={`${headCellClass} hidden md:table-cell`}>Helpful</th>
                <th className={`${headCellClass} hidden lg:table-cell`}>Changed</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((article) => {
                const votes = article.helpfulCount + article.notHelpfulCount;
                return (
                  <tr key={article.id} className={`${rowClass} hover:bg-canvas`}>
                    <td className={cellClass}>
                      <Link
                        to={to(`articles/${article.id}`)}
                        className="font-medium [overflow-wrap:anywhere] hover:underline"
                      >
                        {article.title}
                      </Link>
                      <p className="text-ink-muted">{article.category.name}</p>
                    </td>
                    <td className={`${cellClass} hidden sm:table-cell`}>
                      <ArticleBadges article={article} />
                    </td>
                    <td className={`${cellClass} hidden tabular-nums md:table-cell`}>
                      {article.viewCount}
                    </td>
                    <td className={`${cellClass} hidden tabular-nums md:table-cell`}>
                      {votes > 0 ? (
                        `${article.helpfulCount} of ${votes}`
                      ) : (
                        <span className="text-ink-muted">No votes</span>
                      )}
                    </td>
                    <td className={`${cellClass} text-ink-muted hidden lg:table-cell`}>
                      {formatDate(article.updatedAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
      {data && <Pagination meta={data.meta} noun="articles" onPage={setPage} />}

      <Dialog
        open={editingCategories}
        onClose={() => setEditingCategories(false)}
        title="Article categories"
        description="They are the subjects on the start page of the help center."
      >
        <ArticleCategories />
      </Dialog>
    </Page>
  );
}

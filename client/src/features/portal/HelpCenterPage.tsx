import type { HelpArticleSummary } from '@deskora/shared';
import { BookOpen, ChevronRight, MessageCircleQuestion, Search, SearchX } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Card } from '../../components/shared/Page';
import { EmptyState, ErrorState } from '../../components/shared/states';
import { TextLink } from '../../components/shared/TextLink';
import { Button } from '../../components/ui/Button';
import { buttonClass } from '../../components/ui/button-styles';
import { Pagination } from '../../components/ui/Pagination';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { useTitle } from '../../hooks/use-title';
import { plural } from '../../utils/format';
import { useListHelpArticlesQuery, useListHelpCategoriesQuery } from './help-api';
import { usePortal } from './portal-context';

/** The start page of the portal: search first, then subjects, then all articles. */
export function HelpCenterPage() {
  const { name } = usePortal();
  const [params, setParams] = useSearchParams();
  const q = params.get('q')?.trim() ?? '';
  const categorySlug = params.get('category') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  useTitle(q ? `Search for ${q}` : 'Help center');

  const search = {
    // A single letter finds nothing useful, and the API refuses it.
    ...(q.length > 1 && { q }),
    ...(categorySlug && { category: categorySlug }),
    page,
  };
  const { currentData: articles, error, refetch } = useListHelpArticlesQuery(search);
  const { data: categories } = useListHelpCategoriesQuery();
  const category = categories?.find(({ slug }) => slug === categorySlug);
  const isFiltered = q !== '' || categorySlug !== '';

  const heading = q
    ? `Results for “${q}”${category ? ` in ${category.name}` : ''}`
    : (category?.name ?? 'All articles');

  return (
    <>
      <div className="bg-accent-soft border-line border-b px-4 py-10 sm:py-14">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            How can {name} help?
          </h1>
          <SearchBox key={q} value={q} onSearch={(next) => setParams(next ? { q: next } : {})} />
        </div>
      </div>
      <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        {!isFiltered && categories && categories.length > 0 && (
          <section aria-label="Subjects" className="mb-9">
            <h2 className="mb-3 text-lg font-semibold">Subjects</h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {categories.map(({ name, slug, articleCount }) => (
                <li key={slug}>
                  <Link
                    to={{ search: `?category=${encodeURIComponent(slug)}` }}
                    className="border-line bg-surface hover:border-accent rounded-card block h-full border p-4 transition-colors duration-150"
                  >
                    <span className="block font-medium break-words">{name}</span>
                    <span className="text-ink-muted mt-0.5 block text-sm">
                      {plural(articleCount, 'article')}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-label={heading}>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-lg font-semibold break-words">{heading}</h2>
            {isFiltered && <TextLink to={{ search: '' }}>Show all articles</TextLink>}
          </div>
          <Card>
            {!articles &&
              (error ? (
                <ErrorState error={error} onRetry={() => void refetch()} />
              ) : (
                <SkeletonRows label="Loading articles" rows={5} />
              ))}
            {articles?.data.length === 0 &&
              (isFiltered ? (
                <EmptyState
                  icon={SearchX}
                  title="Nothing found"
                  description="Try other words, or ask the team directly."
                />
              ) : (
                <EmptyState
                  icon={BookOpen}
                  title="No articles yet"
                  description="Ask the team directly, and they will answer you."
                />
              ))}
            <ul className="divide-line divide-y">
              {articles?.data.map((article) => (
                <li key={article.slug}>
                  <ArticleRow article={article} />
                </li>
              ))}
            </ul>
          </Card>
          {articles && articles.meta.totalPages > 1 && (
            <Pagination
              meta={articles.meta}
              noun="articles"
              onPage={(next) => {
                params.set('page', String(next));
                setParams(params);
              }}
            />
          )}
        </section>
        <AskTheTeam />
      </div>
    </>
  );
}

function SearchBox({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(text.trim());
      }}
      className="mt-6 flex gap-2"
    >
      <div className="relative flex-1">
        <Search
          aria-hidden
          className="text-ink-muted pointer-events-none absolute top-3.5 left-3.5 size-5"
        />
        <input
          type="search"
          aria-label="Search the help center"
          placeholder="Search for an answer"
          maxLength={100}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="border-line-strong bg-surface rounded-control placeholder:text-ink-muted h-12 w-full border pr-3 pl-11"
        />
      </div>
      <Button type="submit" className="h-12 px-5">
        Search
      </Button>
    </form>
  );
}

function ArticleRow({ article }: { article: HelpArticleSummary }) {
  const { to } = usePortal();
  const { title, slug, excerpt, category } = article;
  return (
    <Link
      to={to(`articles/${slug}`)}
      className="hover:bg-canvas flex items-center gap-3 px-4 py-3.5 focus-visible:-outline-offset-2"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-medium break-words">{title}</span>
        {excerpt && (
          <span className="text-ink-muted mt-0.5 block text-[15px] leading-6 break-words">
            {excerpt}
          </span>
        )}
        <span className="text-ink-muted mt-1 block text-sm">{category.name}</span>
      </span>
      <ChevronRight aria-hidden className="text-ink-muted size-5 shrink-0" />
    </Link>
  );
}

/** Below every page of the help center, for those who did not find an answer. */
export function AskTheTeam() {
  const { to } = usePortal();
  return (
    <aside
      aria-label="Ask the team"
      className="border-line bg-surface rounded-card mt-9 flex flex-wrap items-center gap-4 border p-5"
    >
      <MessageCircleQuestion aria-hidden className="text-accent size-7" strokeWidth={1.5} />
      <div className="min-w-56 flex-1">
        <h2 className="font-semibold">Did not find an answer?</h2>
        <p className="text-ink-muted mt-0.5 text-[15px]">
          Write to the team. You can follow every answer here.
        </p>
      </div>
      <Link to={to('tickets/new')} className={buttonClass()}>
        Send a request
      </Link>
    </aside>
  );
}

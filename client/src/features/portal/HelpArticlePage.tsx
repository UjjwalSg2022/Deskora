import { articleFeedbackSchema, type HelpArticle } from '@deskora/shared';
import { ArrowLeft, FileQuestion } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Form } from '../../components/shared/Form';
import { EmptyState, ErrorState, Splash } from '../../components/shared/states';
import { TextLink } from '../../components/shared/TextLink';
import { Button } from '../../components/ui/Button';
import { TextAreaField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useTitle } from '../../hooks/use-title';
import { useToast } from '../../hooks/use-toast';
import { hasCode } from '../../services/api-error';
import { formatDate } from '../../utils/format';
import { Markdown } from '../conversations/Markdown';
import { useGetHelpArticleQuery, useSendFeedbackMutation } from './help-api';
import { AskTheTeam } from './HelpCenterPage';
import { usePortal } from './portal-context';

export function HelpArticlePage() {
  const { articleSlug = '' } = useParams();
  const { to } = usePortal();
  const { currentData: article, error, refetch } = useGetHelpArticleQuery(articleSlug);
  if (article) return <Article key={article.slug} article={article} />;
  if (hasCode(error, 'NOT_FOUND')) {
    return (
      <EmptyState
        icon={FileQuestion}
        title="This article does not exist"
        description="It may have been removed, or the address is mistyped."
        action={<TextLink to={to()}>Back to the help center</TextLink>}
      />
    );
  }
  return error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />;
}

function Article({ article }: { article: HelpArticle }) {
  const { title, slug, category, body, updatedAt } = article;
  const { to } = usePortal();
  useTitle(title);
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-7 sm:px-6">
      <Link
        to={{ pathname: to(), search: `?category=${encodeURIComponent(category.slug)}` }}
        className="text-ink-muted hover:text-ink inline-flex min-h-8 items-center gap-1.5 text-[15px]"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {category.name}
      </Link>
      <article className="mt-3">
        <h1 className="text-2xl leading-tight font-semibold tracking-tight break-words sm:text-3xl">
          {title}
        </h1>
        <p className="text-ink-muted mt-2 mb-6 text-sm">Updated {formatDate(updatedAt)}</p>
        <Markdown look="article">{body}</Markdown>
      </article>
      <Feedback slug={slug} />
      <AskTheTeam />
    </div>
  );
}

function Feedback({ slug }: { slug: string }) {
  const [send, { isLoading }] = useSendFeedbackMutation();
  const [step, setStep] = useState<'ask' | 'comment' | 'done'>('ask');
  const toast = useToast();
  const answer = (helpful: boolean) =>
    void send({ slug, input: { helpful } })
      .unwrap()
      .then(() => setStep(helpful ? 'done' : 'comment'))
      .catch(toast.error);
  return (
    <section aria-label="Feedback" className="border-line mt-10 border-t pt-6">
      {step === 'ask' && (
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-medium">Did this article help?</h2>
          <Button variant="secondary" disabled={isLoading} onClick={() => answer(true)}>
            Yes
          </Button>
          <Button variant="secondary" disabled={isLoading} onClick={() => answer(false)}>
            No
          </Button>
        </div>
      )}
      {step === 'comment' && <CommentForm slug={slug} onDone={() => setStep('done')} />}
      <p role="status">{step === 'done' && 'Thank you. This helps us to improve the article.'}</p>
    </section>
  );
}

function CommentForm({ slug, onDone }: { slug: string; onDone: () => void }) {
  const [send] = useSendFeedbackMutation();
  const { register, errors, formProps } = useApiForm(
    articleFeedbackSchema.pick({ comment: true }),
    {
      defaultValues: { comment: '' },
      onSubmit: async ({ comment }) => {
        if (comment) await send({ slug, input: { helpful: false, comment } }).unwrap();
        onDone();
      },
    },
  );
  return (
    <Form {...formProps} submitLabel="Send">
      <TextAreaField
        label="What was missing?"
        hint="Do not write personal details here."
        rows={3}
        error={errors.comment?.message}
        {...register('comment')}
      />
    </Form>
  );
}

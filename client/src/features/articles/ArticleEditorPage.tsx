import { ARTICLE_VISIBILITIES, createArticleSchema, type Article } from '@deskora/shared';
import { useState } from 'react';
import { useWatch } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { Form } from '../../components/shared/Form';
import { Page } from '../../components/shared/Page';
import { ErrorState, Splash } from '../../components/shared/states';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useToast } from '../../hooks/use-toast';
import { Markdown } from '../conversations/Markdown';
import { useWorkspace } from '../workspace/workspace-context';
import {
  useCreateArticleMutation,
  useGetArticleQuery,
  useListArticleCategoriesQuery,
  useUpdateArticleMutation,
} from './article-api';

const { shape } = createArticleSchema;
const formSchema = z.strictObject({
  title: shape.title,
  categoryId: shape.categoryId,
  visibility: z.enum(ARTICLE_VISIBILITIES),
  excerpt: shape.excerpt.unwrap(),
  body: shape.body,
});

export function NewArticlePage() {
  return <Editor />;
}

export function EditArticlePage() {
  const { articleId = '' } = useParams();
  const { currentData: article, error, refetch } = useGetArticleQuery(articleId);
  if (article) return <Editor key={article.id} article={article} />;
  return error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />;
}

function Editor({ article }: { article?: Article }) {
  const { can, to } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: categories } = useListArticleCategoriesQuery();
  const [create] = useCreateArticleMutation();
  const [update] = useUpdateArticleMutation();
  const [isPreview, setPreview] = useState(false);
  const { register, control, errors, formProps } = useApiForm(formSchema, {
    defaultValues: {
      title: article?.title ?? '',
      categoryId: article?.category.id ?? '',
      visibility: article?.visibility ?? 'public',
      excerpt: article?.excerpt ?? '',
      body: article?.body ?? '',
    },
    onSubmit: async (input) => {
      const saved = await (article ? update({ id: article.id, input }) : create(input)).unwrap();
      toast.success(article ? 'Article saved.' : 'Draft saved. Publish it when it is ready.');
      await navigate(to(`articles/${saved.id}`), { replace: true });
    },
  });
  const body = useWatch({ control, name: 'body' });

  if (!can('articles.manage')) {
    return (
      <Page title="Articles" width="narrow">
        <Alert tone="info">Only the owner and admins can write articles.</Alert>
      </Page>
    );
  }
  return (
    <Page title={article ? 'Edit article' : 'New article'} width="narrow">
      {categories?.length === 0 && (
        <div className="mb-4">
          <Alert tone="info">
            An article needs a category. Create the first one under Articles, Categories.
          </Alert>
        </div>
      )}
      <div className="border-line bg-surface rounded-card border p-4 sm:p-6">
        <Form
          {...formProps}
          submitLabel={article ? 'Save article' : 'Save draft'}
          onCancel={() => void navigate(to(article ? `articles/${article.id}` : 'articles'))}
        >
          <TextField label="Title" error={errors.title?.message} {...register('title')} />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              // The options arrive later than the form, and the browser forgets the choice then.
              key={categories ? 'loaded' : 'loading'}
              label="Category"
              error={errors.categoryId?.message}
              {...register('categoryId')}
            >
              <option value="">Choose a category</option>
              {categories?.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
            <SelectField label="Who can read it?" {...register('visibility')}>
              <option value="public">Everybody</option>
              <option value="internal">Only the team</option>
            </SelectField>
          </div>
          <TextField
            label="Short summary (optional)"
            hint="Stands below the title in lists."
            error={errors.excerpt?.message}
            {...register('excerpt')}
          />
          <div>
            <div role="group" aria-label="Text" className="mb-2 flex gap-1">
              {[false, true].map((preview) => (
                <Button
                  key={String(preview)}
                  size="sm"
                  variant="secondary"
                  aria-pressed={isPreview === preview}
                  className="aria-pressed:bg-ink aria-pressed:text-white"
                  onClick={() => setPreview(preview)}
                >
                  {preview ? 'Preview' : 'Write'}
                </Button>
              ))}
            </div>
            {/* Hidden, not removed, so that the text and the undo history stay. */}
            <div hidden={isPreview}>
              <TextAreaField
                label="Article"
                rows={18}
                hint="Markdown: # for a heading, - for a list, **bold**, and [text](https://address) for a link."
                error={errors.body?.message}
                {...register('body')}
              />
            </div>
            {isPreview && (
              <div
                role="region"
                aria-label="Preview"
                className="border-line rounded-control min-h-40 border p-4"
              >
                {body.trim() ? (
                  <Markdown look="article">{body}</Markdown>
                ) : (
                  <p className="text-ink-muted">Nothing written yet.</p>
                )}
              </div>
            )}
          </div>
        </Form>
      </div>
    </Page>
  );
}

import { createArticleCategorySchema, type ArticleCategory } from '@deskora/shared';
import { useState } from 'react';
import { Form } from '../../components/shared/Form';
import { ErrorState, Splash } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useToast } from '../../hooks/use-toast';
import {
  useCreateArticleCategoryMutation,
  useDeleteArticleCategoryMutation,
  useListArticleCategoriesQuery,
  useUpdateArticleCategoryMutation,
} from './article-api';

const formSchema = createArticleCategorySchema.pick({ name: true });

export function ArticleCategories() {
  const { data, error, refetch } = useListArticleCategoriesQuery();
  const [remove] = useDeleteArticleCategoryMutation();
  const [create] = useCreateArticleCategoryMutation();
  const [update] = useUpdateArticleCategoryMutation();
  const [editing, setEditing] = useState<ArticleCategory | null>(null);
  const toast = useToast();

  if (!data) {
    return error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />;
  }
  return (
    <>
      <ul className="divide-line mb-4 divide-y">
        {data.map((category) => (
          <li key={category.id} className="flex items-center gap-2 py-2">
            {editing?.id === category.id ? (
              <div className="flex-1">
                <NameForm
                  label="New name"
                  name={category.name}
                  submitLabel="Save"
                  onCancel={() => setEditing(null)}
                  onSubmit={async (name) => {
                    await update({ id: category.id, name }).unwrap();
                    setEditing(null);
                  }}
                />
              </div>
            ) : (
              <>
                <span className="min-w-0 flex-1 truncate font-medium">{category.name}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Rename ${category.name}`}
                  onClick={() => setEditing(category)}
                >
                  Rename
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Delete ${category.name}`}
                  // The API refuses this while the category has articles, so nothing gets lost.
                  onClick={() => void remove(category.id).unwrap().catch(toast.error)}
                >
                  Delete
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
      <NameForm
        // A new form after each category, so the box is empty again.
        key={data.length}
        label="Add a category"
        name=""
        submitLabel="Add"
        onSubmit={(name) => create({ name }).unwrap()}
      />
    </>
  );
}

interface NameFormProps {
  label: string;
  name: string;
  submitLabel: string;
  onCancel?: () => void;
  onSubmit: (name: string) => Promise<unknown>;
}

function NameForm({ label, name, submitLabel, onCancel, onSubmit }: NameFormProps) {
  const { register, errors, formProps } = useApiForm(formSchema, {
    defaultValues: { name },
    onSubmit: (values) => onSubmit(values.name),
  });
  return (
    <Form {...formProps} submitLabel={submitLabel} onCancel={onCancel}>
      <TextField label={label} error={errors.name?.message} {...register('name')} />
    </Form>
  );
}

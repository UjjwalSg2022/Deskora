import {
  createCategorySchema,
  createTagSchema,
  TAG_COLORS,
  type Category,
  type Tag,
} from '@deskora/shared';
import { Plus, Tags } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { Form } from '../../components/shared/Form';
import { Page, Section } from '../../components/shared/Page';
import { EmptyState, ErrorState } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Dialog } from '../../components/ui/Dialog';
import { SelectField, TextField } from '../../components/ui/Field';
import { Pill } from '../../components/ui/Pill';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { useApiForm } from '../../hooks/use-api-form';
import { useToast } from '../../hooks/use-toast';
import { useListPoliciesQuery } from '../sla/sla-api';
import { useActiveTeams } from '../teams/use-active-teams';
import { TagDot } from './TagChip';
import {
  useCreateCategoryMutation,
  useCreateTagMutation,
  useDeleteTagMutation,
  useListCategoriesQuery,
  useListTagsQuery,
  useUpdateCategoryMutation,
  useUpdateTagMutation,
} from './taxonomy-api';

export function TaxonomyPage() {
  return (
    <Page title="Categories and tags" width="narrow">
      <Categories />
      <TagList />
    </Page>
  );
}

function Categories() {
  const { data, error, refetch } = useListCategoriesQuery();
  const teams = useActiveTeams();
  const { data: policies } = useListPoliciesQuery();
  const [update] = useUpdateCategoryMutation();
  const [open, setOpen] = useState<Category | 'new' | null>(null);
  const toast = useToast();
  const teamName = (id: string | null) =>
    teams.find((team) => (id ? team.id === id : team.isDefault))?.name;

  const policyName = (id: string | null) =>
    policies?.find((policy) => (id ? policy.id === id : policy.isDefault))?.name;

  const setArchived = ({ id, name }: Category, archived: boolean) =>
    update({ id, archived })
      .unwrap()
      .then(() => toast.success(archived ? `${name} archived.` : `${name} is back.`))
      .catch(toast.error);

  return (
    <Section
      title="Categories"
      description="What a ticket is about. Each category sends new tickets to a team and sets their deadlines."
      actions={
        <Button variant="secondary" size="sm" onClick={() => setOpen('new')}>
          <Plus aria-hidden className="size-4" />
          New category
        </Button>
      }
    >
      {!data &&
        (error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : (
          <SkeletonRows label="Loading categories" rows={4} />
        ))}
      <ul className="divide-line divide-y">
        {data?.map((category) => (
          <li
            key={category.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 last:pb-0"
          >
            <div className="min-w-40 flex-1">
              <p className="flex items-center gap-2 font-medium">
                {category.name}
                {category.archivedAt && <Pill>Archived</Pill>}
                {!category.visibleInPortal && <Pill>Team only</Pill>}
              </p>
              <p className="text-ink-muted">
                Goes to {teamName(category.defaultTeamId)}
                {policies && `, with the SLA ${policyName(category.slaPolicyId)}`}
              </p>
            </div>
            {!category.archivedAt && (
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Edit ${category.name}`}
                onClick={() => setOpen(category)}
              >
                Edit
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${category.archivedAt ? 'Bring back' : 'Archive'} ${category.name}`}
              onClick={() => void setArchived(category, !category.archivedAt)}
            >
              {category.archivedAt ? 'Bring back' : 'Archive'}
            </Button>
          </li>
        ))}
      </ul>
      <Dialog
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open === 'new' ? 'New category' : 'Edit category'}
      >
        {open && (
          <CategoryForm category={open === 'new' ? undefined : open} onDone={() => setOpen(null)} />
        )}
      </Dialog>
    </Section>
  );
}

const categoryFormSchema = z.strictObject({
  name: createCategorySchema.shape.name,
  defaultTeamId: z.string(),
  slaPolicyId: z.string(),
  visibleInPortal: z.boolean(),
});

function CategoryForm({ category, onDone }: { category?: Category; onDone: () => void }) {
  const teams = useActiveTeams();
  const { data: policies } = useListPoliciesQuery();
  const [create] = useCreateCategoryMutation();
  const [update] = useUpdateCategoryMutation();
  const { register, errors, formProps } = useApiForm(categoryFormSchema, {
    defaultValues: {
      name: category?.name ?? '',
      defaultTeamId: category?.defaultTeamId ?? '',
      slaPolicyId: category?.slaPolicyId ?? '',
      visibleInPortal: category?.visibleInPortal ?? true,
    },
    onSubmit: async ({ name, defaultTeamId, slaPolicyId, visibleInPortal }) => {
      if (category) {
        await update({
          id: category.id,
          name,
          visibleInPortal,
          defaultTeamId: defaultTeamId || null,
          slaPolicyId: slaPolicyId || null,
        }).unwrap();
      } else {
        await create({
          name,
          visibleInPortal,
          ...(defaultTeamId && { defaultTeamId }),
          ...(slaPolicyId && { slaPolicyId }),
        }).unwrap();
      }
      onDone();
    },
  });
  return (
    <Form {...formProps} submitLabel={category ? 'Save' : 'Create category'} onCancel={onDone}>
      <TextField label="Name" error={errors.name?.message} {...register('name')} />
      <SelectField
        label="Send new tickets to"
        error={errors.defaultTeamId?.message}
        {...register('defaultTeamId')}
      >
        <option value="">The default team of the workspace</option>
        {teams.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="SLA policy"
        error={errors.slaPolicyId?.message}
        {...register('slaPolicyId')}
      >
        <option value="">The default policy of the workspace</option>
        {policies
          ?.filter(({ isDefault, id }) => !isDefault || id === category?.slaPolicyId)
          .map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
      </SelectField>
      <label className="flex min-h-8 cursor-pointer items-center gap-2.5">
        <input type="checkbox" className="accent-accent size-4" {...register('visibleInPortal')} />
        Customers can choose it in the portal
      </label>
    </Form>
  );
}

function TagList() {
  const { data, error, refetch } = useListTagsQuery();
  const [open, setOpen] = useState<Tag | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Tag | null>(null);
  const [remove] = useDeleteTagMutation();
  return (
    <Section
      title="Tags"
      description="Extra labels for finding tickets. A ticket can have up to 10."
      actions={
        <Button variant="secondary" size="sm" onClick={() => setOpen('new')}>
          <Plus aria-hidden className="size-4" />
          New tag
        </Button>
      }
    >
      {!data &&
        (error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : (
          <SkeletonRows label="Loading tags" rows={2} />
        ))}
      {data?.length === 0 && (
        <EmptyState
          icon={Tags}
          title="No tags yet"
          description="Create one for something you often search for, such as VIP or Refund."
        />
      )}
      <ul className="divide-line divide-y">
        {data?.map((tag) => (
          <li key={tag.id} className="flex items-center gap-3 py-2.5 last:pb-0">
            <TagDot color={tag.color} />
            <p className="min-w-0 flex-1 truncate font-medium">{tag.name}</p>
            <Button
              variant="secondary"
              size="sm"
              aria-label={`Edit ${tag.name}`}
              onClick={() => setOpen(tag)}
            >
              Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Delete ${tag.name}`}
              onClick={() => setDeleting(tag)}
            >
              Delete
            </Button>
          </li>
        ))}
      </ul>
      <Dialog
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open === 'new' ? 'New tag' : 'Edit tag'}
      >
        {open && <TagForm tag={open === 'new' ? undefined : open} onDone={() => setOpen(null)} />}
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={deleting ? `Delete ${deleting.name}?` : ''}
        description="It is removed from every ticket. This cannot be undone."
        confirmLabel="Delete tag"
        onConfirm={() => remove(deleting?.id ?? '').unwrap()}
      />
    </Section>
  );
}

function TagForm({ tag, onDone }: { tag?: Tag; onDone: () => void }) {
  const [create] = useCreateTagMutation();
  const [update] = useUpdateTagMutation();
  const { register, errors, formProps } = useApiForm(createTagSchema, {
    defaultValues: { name: tag?.name ?? '', color: tag?.color ?? 'violet' },
    onSubmit: async (values) => {
      await (tag ? update({ id: tag.id, ...values }) : create(values)).unwrap();
      onDone();
    },
  });
  return (
    <Form {...formProps} submitLabel={tag ? 'Save' : 'Create tag'} onCancel={onDone}>
      <TextField label="Name" error={errors.name?.message} {...register('name')} />
      <fieldset>
        <legend className="mb-1.5 font-medium">Colour</legend>
        <div className="flex flex-wrap gap-1.5">
          {TAG_COLORS.map((color) => (
            <label
              key={color}
              className="border-line has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:outline-accent rounded-control flex h-8 cursor-pointer items-center gap-1.5 border px-2.5 capitalize has-focus-visible:outline-2"
            >
              <input type="radio" value={color} className="sr-only" {...register('color')} />
              <TagDot color={color} />
              {color}
            </label>
          ))}
        </div>
      </fieldset>
    </Form>
  );
}

import { createWorkspaceSchema, isReservedSlug, slugAvailabilitySchema } from '@deskora/shared';
import { useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { Form } from '../../components/shared/Form';
import { TextLink } from '../../components/shared/TextLink';
import { TimezoneField } from '../../components/shared/TimezoneField';
import { TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useDebounced } from '../../hooks/use-debounced';
import { AuthLayout } from '../../layouts/AuthLayout';
import { deviceTimezone, slugFrom } from '../../utils/format';
import { useSwitchWorkspaceMutation } from '../auth/auth-api';
import { useCheckSlugQuery, useCreateWorkspaceMutation } from './workspace-api';

/** Tells early whether an address is free. Creating the workspace checks it again. */
function useSlugHint(slug: string): string {
  const settled = useDebounced(slug);
  const valid = slugAvailabilitySchema.safeParse({ slug: settled }).success;
  const reserved = isReservedSlug(settled);
  const { currentData } = useCheckSlugQuery(settled, { skip: !valid || reserved });
  if (reserved || currentData?.available === false) return 'This address is taken. Try another.';
  if (valid && currentData?.available) return 'This address is free. You cannot change it later.';
  return 'Used in links to your workspace. You cannot change it later.';
}

export function NewWorkspacePage() {
  const navigate = useNavigate();
  const [create] = useCreateWorkspaceMutation();
  const [switchWorkspace] = useSwitchWorkspaceMutation();
  const { register, setValue, control, errors, formState, formProps } = useApiForm(
    createWorkspaceSchema,
    {
      defaultValues: { name: '', slug: '', timezone: deviceTimezone() },
      onSubmit: async (values) => {
        const { id, slug } = await create(values).unwrap();
        await switchWorkspace(id).unwrap();
        await navigate(`/app/${slug}`, { replace: true });
      },
    },
  );
  const hint = useSlugHint(useWatch({ control, name: 'slug' }));
  // Follows the name until the person writes an address of their own.
  const slugIsOwn = formState.dirtyFields.slug;

  return (
    <AuthLayout
      title="Create a workspace"
      description="A private place for your company's tickets, customers and team."
      footer={<TextLink to="/workspaces">See your workspaces</TextLink>}
    >
      <Form {...formProps} submitLabel="Create workspace" wide>
        <TextField
          label="Company or team name"
          autoComplete="organization"
          error={errors.name?.message}
          {...register('name', {
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
              if (!slugIsOwn) setValue('slug', slugFrom(event.target.value));
            },
          })}
        />
        <TextField
          label="Workspace address"
          hint={hint}
          spellCheck={false}
          autoCapitalize="none"
          error={errors.slug?.message}
          {...register('slug')}
        />
        <TimezoneField
          label="Timezone"
          error={errors.timezone?.message}
          {...register('timezone')}
        />
      </Form>
    </AuthLayout>
  );
}

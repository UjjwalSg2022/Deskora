import {
  createCustomerSchema,
  createTicketSchema,
  TICKET_PRIORITIES,
  type Attachment,
  type PersonRef,
} from '@deskora/shared';
import { useState } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { Form } from '../../components/shared/Form';
import { Page } from '../../components/shared/Page';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useToast } from '../../hooks/use-toast';
import { PRIORITY_LABELS } from '../../utils/labels';
import { useDiscardFileMutation, useUploadFileMutation } from '../attachments/attachment-api';
import { FilePicker } from '../attachments/FilePicker';
import { CustomerPicker } from '../customers/CustomerPicker';
import { useListCategoriesQuery } from '../taxonomy/taxonomy-api';
import { useActiveTeams } from '../teams/use-active-teams';
import { useWorkspace } from '../workspace/workspace-context';
import { TagPicker } from './TagPicker';
import { useCreateTicketMutation } from './ticket-api';
import { useAssignees } from './use-assignees';

const { shape } = createTicketSchema;

/** The API takes a known customer or a new one. The form has boxes for both. */
const formSchema = z
  .strictObject({
    customerKind: z.enum(['known', 'new']),
    customerId: z.string(),
    customerName: z.string(),
    customerEmail: z.string(),
    subject: shape.subject,
    description: shape.description,
    priority: z.enum(TICKET_PRIORITIES),
    categoryId: z.string(),
    assignedTeamId: z.string(),
    assignedAgentId: z.string(),
    tagIds: z.array(z.string()),
  })
  .superRefine((form, context) => {
    const refuse = (path: string, message: string) =>
      context.addIssue({ code: 'custom', path: [path], message });
    if (form.customerKind === 'known') {
      if (!form.customerId) refuse('customerId', 'Choose a customer.');
      return;
    }
    const name = createCustomerSchema.shape.name.safeParse(form.customerName);
    const email = createCustomerSchema.shape.email.safeParse(form.customerEmail);
    if (!name.success) refuse('customerName', name.error.issues[0]?.message ?? '');
    if (!email.success) refuse('customerEmail', email.error.issues[0]?.message ?? '');
  });

export function NewTicketPage() {
  const { to } = useWorkspace();
  const navigate = useNavigate();
  const { state } = useLocation() as { state: { customer?: PersonRef } | null };
  const [customer, setCustomer] = useState<PersonRef | null>(state?.customer ?? null);
  const teams = useActiveTeams();
  const { data: categories } = useListCategoriesQuery();
  const [create] = useCreateTicketMutation();
  const toast = useToast();
  const [upload] = useUploadFileMutation();
  const [discard] = useDiscardFileMutation();
  const [files, setFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);

  const { register, control, setValue, errors, formProps } = useApiForm(formSchema, {
    defaultValues: {
      customerKind: 'known',
      customerId: customer?.id ?? '',
      customerName: '',
      customerEmail: '',
      subject: '',
      description: '',
      priority: 'medium',
      categoryId: '',
      assignedTeamId: '',
      assignedAgentId: '',
      tagIds: [],
    },
    onSubmit: async (form) => {
      const ticket = await create({
        subject: form.subject,
        description: form.description,
        priority: form.priority,
        tagIds: form.tagIds,
        attachmentIds: files.map(({ id }) => id),
        ...(form.customerKind === 'known'
          ? { customerId: form.customerId }
          : { customer: { name: form.customerName, email: form.customerEmail } }),
        ...(form.categoryId && { categoryId: form.categoryId }),
        ...(form.assignedTeamId && { assignedTeamId: form.assignedTeamId }),
        ...(form.assignedAgentId && { assignedAgentId: form.assignedAgentId }),
      }).unwrap();
      toast.success(`Ticket #${ticket.number} created.`);
      // An agent can create a ticket for a team they are not in, and then cannot open it.
      await navigate(to(`tickets/${ticket.number}`), { replace: true });
    },
  });

  const [customerKind, categoryId, assignedTeamId] = useWatch({
    control,
    name: ['customerKind', 'categoryId', 'assignedTeamId'],
  });
  // The API picks the team in the same order: chosen, then category, then default.
  const defaultTeam = teams.find(({ isDefault }) => isDefault);
  const categoryTeamId = categories?.find(({ id }) => id === categoryId)?.defaultTeamId;
  const automaticTeam = teams.find(({ id }) => id === categoryTeamId) ?? defaultTeam;
  const assignees = useAssignees(assignedTeamId || (automaticTeam?.id ?? ''));
  const clearAgent = () => setValue('assignedAgentId', '');

  return (
    <Page title="New ticket" width="narrow">
      <div className="border-line bg-surface rounded-card border p-4 sm:p-6">
        <Form
          {...formProps}
          busy={formProps.busy || uploading}
          submitLabel="Create ticket"
          onCancel={() => void navigate(-1)}
        >
          <fieldset>
            <legend className="sr-only">Who needs help?</legend>
            <div className="bg-neutral-soft rounded-control mb-3 inline-flex p-0.5">
              {(
                [
                  ['known', 'Existing customer'],
                  ['new', 'New customer'],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className="text-ink-muted has-checked:bg-surface has-checked:text-ink has-focus-visible:outline-accent cursor-pointer rounded-[5px] px-3 py-1.5 font-medium has-checked:shadow-xs has-focus-visible:outline-2"
                >
                  <input
                    type="radio"
                    value={value}
                    className="sr-only"
                    {...register('customerKind')}
                  />
                  {label}
                </label>
              ))}
            </div>
            {customerKind === 'known' ? (
              <CustomerPicker
                value={customer}
                onChange={(next) => {
                  setCustomer(next);
                  setValue('customerId', next?.id ?? '', { shouldValidate: next !== null });
                }}
                error={errors.customerId?.message}
              />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label="Customer name"
                  autoComplete="off"
                  error={errors.customerName?.message}
                  {...register('customerName')}
                />
                <TextField
                  label="Customer email"
                  type="email"
                  autoComplete="off"
                  hint="If we know this email, the ticket goes to that customer."
                  error={errors.customerEmail?.message}
                  {...register('customerEmail')}
                />
              </div>
            )}
          </fieldset>
          <TextField label="Subject" error={errors.subject?.message} {...register('subject')} />
          <TextAreaField
            label="Description"
            error={errors.description?.message}
            {...register('description')}
          />
          <FilePicker
            files={files}
            onAdd={(file) => setFiles((before) => [...before, file])}
            onRemove={({ id }) => setFiles((before) => before.filter((file) => file.id !== id))}
            upload={(file) => upload(file).unwrap()}
            discard={(id) => discard(id).unwrap()}
            onBusy={setUploading}
            disabled={formProps.busy}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Priority" {...register('priority')}>
              {TICKET_PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {PRIORITY_LABELS[value]}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Category"
              error={errors.categoryId?.message}
              {...register('categoryId', { onChange: clearAgent })}
            >
              <option value="">No category</option>
              {categories
                ?.filter(({ archivedAt }) => !archivedAt)
                .map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </SelectField>
            <SelectField
              label="Team"
              error={errors.assignedTeamId?.message}
              {...register('assignedTeamId', { onChange: clearAgent })}
            >
              <option value="">
                {automaticTeam ? `Automatic (${automaticTeam.name})` : 'Automatic'}
              </option>
              {teams.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Assign to"
              error={errors.assignedAgentId?.message}
              {...register('assignedAgentId')}
            >
              <option value="">Nobody yet</option>
              {assignees.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
          </div>
          <div>
            <p className="mb-1.5 font-medium">Tags</p>
            <Controller
              control={control}
              name="tagIds"
              render={({ field }) => <TagPicker value={field.value} onChange={field.onChange} />}
            />
          </div>
        </Form>
      </div>
    </Page>
  );
}

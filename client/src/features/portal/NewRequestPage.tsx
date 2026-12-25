import { createPortalTicketSchema } from '@deskora/shared';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { Form } from '../../components/shared/Form';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useToast } from '../../hooks/use-toast';
import { FilePicker } from '../attachments/FilePicker';
import { portalApi } from './portal-api';
import { usePortal } from './portal-context';
import { PortalPage } from './PortalPage';
import { usePortalFiles } from './use-portal-files';

const { shape } = createPortalTicketSchema;
const formSchema = z.strictObject({
  subject: shape.subject,
  description: shape.description,
  categoryId: z.string(),
});

export function NewRequestPage() {
  const { to } = usePortal();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: categories = [] } = portalApi.useListCategoriesQuery();
  const [create] = portalApi.useCreateTicketMutation();
  const { files, uploading, picker } = usePortalFiles();
  const { register, errors, formProps } = useApiForm(formSchema, {
    defaultValues: { subject: '', description: '', categoryId: '' },
    onSubmit: async ({ categoryId, ...values }) => {
      const ticket = await create({
        ...values,
        ...(categoryId && { categoryId }),
        attachmentIds: files.map(({ id }) => id),
      }).unwrap();
      toast.success(`Request #${ticket.number} sent.`);
      await navigate(to(`tickets/${ticket.id}`), { replace: true });
    },
  });

  return (
    <PortalPage title="New request">
      <div className="border-line bg-surface rounded-card border p-4 sm:p-6">
        <Form
          {...formProps}
          busy={formProps.busy || uploading}
          submitLabel="Send request"
          onCancel={() => void navigate(to('tickets'))}
        >
          <TextField
            label="What is it about?"
            error={errors.subject?.message}
            {...register('subject')}
          />
          {categories.length > 0 && (
            <SelectField
              label="Subject area"
              error={errors.categoryId?.message}
              {...register('categoryId')}
            >
              <option value="">I am not sure</option>
              {categories.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
          )}
          <TextAreaField
            label="What happened?"
            hint="Tell us what you did, what you expected and what you saw."
            rows={7}
            error={errors.description?.message}
            {...register('description')}
          />
          <FilePicker {...picker} disabled={formProps.busy} />
        </Form>
      </div>
    </PortalPage>
  );
}

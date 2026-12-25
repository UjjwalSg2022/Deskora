import { createTicketSchema, type TicketDetail } from '@deskora/shared';
import { useState } from 'react';
import { z } from 'zod';
import { Form } from '../../components/shared/Form';
import { Alert } from '../../components/ui/Alert';
import { TextAreaField, TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { hasCode } from '../../services/api-error';
import { useUpdateTicketMutation } from './ticket-api';

const formSchema = z.strictObject({
  subject: createTicketSchema.shape.subject,
  description: createTicketSchema.shape.description,
});

export function EditTicketForm({ ticket, onDone }: { ticket: TicketDetail; onDone: () => void }) {
  const { id, number } = ticket;
  const [update] = useUpdateTicketMutation();
  // The page behind this form refreshes by itself. The version that was on the screen when
  // the person started to write is what shows whether someone else changed the ticket since.
  const [openedVersion] = useState(ticket.version);
  const [conflict, setConflict] = useState(false);

  const { register, errors, formProps } = useApiForm(formSchema, {
    defaultValues: { subject: ticket.subject, description: ticket.description },
    onSubmit: async (values) => {
      const version = conflict ? ticket.version : openedVersion;
      try {
        await update({ id, number, input: { version, ...values } }).unwrap();
        onDone();
      } catch (error) {
        if (!hasCode(error, 'VERSION_CONFLICT')) throw error;
        setConflict(true);
      }
    },
  });

  return (
    <>
      {conflict && (
        <div className="mb-4">
          <Alert tone="warning">
            Someone else changed this ticket while you were writing. To keep your text, save again.
            To see theirs first, cancel and look at the ticket.
          </Alert>
        </div>
      )}
      <Form {...formProps} submitLabel={conflict ? 'Save again' : 'Save'} onCancel={onDone}>
        <TextField label="Subject" error={errors.subject?.message} {...register('subject')} />
        <TextAreaField
          label="Description"
          rows={10}
          error={errors.description?.message}
          {...register('description')}
        />
      </Form>
    </>
  );
}

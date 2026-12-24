import { createCustomerSchema, type Customer } from '@deskora/shared';
import { z } from 'zod';
import { Form } from '../../components/shared/Form';
import { TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useCreateCustomerMutation, useUpdateCustomerMutation } from './customer-api';

const { shape } = createCustomerSchema;
/** An empty box means "not known", which the API expects as a missing value. */
const optional = <T extends z.ZodType>(rule: T) => z.union([z.literal(''), rule]);
const formSchema = z.strictObject({
  name: shape.name,
  email: shape.email,
  phone: optional(shape.phone.unwrap()),
  company: optional(shape.company.unwrap()),
});

interface CustomerFormProps {
  customer?: Customer;
  onDone: (id: string) => void;
  onCancel: () => void;
}

export function CustomerForm({ customer, onDone, onCancel }: CustomerFormProps) {
  const [create] = useCreateCustomerMutation();
  const [update] = useUpdateCustomerMutation();
  const { register, errors, formProps } = useApiForm(formSchema, {
    defaultValues: {
      name: customer?.name ?? '',
      email: customer?.email ?? '',
      phone: customer?.phone ?? '',
      company: customer?.company ?? '',
    },
    onSubmit: async ({ name, email, phone, company }) => {
      if (customer) {
        const { id } = customer;
        await update({ id, name, phone: phone || null, company: company || null }).unwrap();
        onDone(id);
      } else {
        const created = await create({
          name,
          email,
          ...(phone && { phone }),
          ...(company && { company }),
        }).unwrap();
        onDone(created.id);
      }
    },
  });
  return (
    <Form {...formProps} submitLabel={customer ? 'Save' : 'Create customer'} onCancel={onCancel}>
      <TextField label="Name" error={errors.name?.message} {...register('name')} />
      <TextField
        label="Email"
        type="email"
        readOnly={customer !== undefined}
        hint={customer && 'An email cannot be changed, because it belongs to one inbox.'}
        error={errors.email?.message}
        {...register('email')}
      />
      <TextField
        label="Phone"
        type="tel"
        hint="Optional"
        error={errors.phone?.message}
        {...register('phone')}
      />
      <TextField
        label="Company"
        hint="Optional"
        error={errors.company?.message}
        {...register('company')}
      />
    </Form>
  );
}

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type DefaultValues, type FieldValues, type Path } from 'react-hook-form';
import type { z } from 'zod';
import { isApiError, messageOf } from '../services/api-error';

interface ApiFormOptions<Input, Output> {
  defaultValues: DefaultValues<Input>;
  onSubmit: (values: Output) => Promise<unknown>;
}

/**
 * A form that checks its input with a schema of the shared package, the same one the API
 * uses. What the API refuses is shown at the field it belongs to, or else above the form.
 */
export function useApiForm<Input extends FieldValues, Output>(
  schema: z.ZodType<Output, Input>,
  { defaultValues, onSubmit }: ApiFormOptions<Input, Output>,
) {
  const form = useForm<Input, unknown, Output>({
    resolver: zodResolver(schema),
    defaultValues,
    mode: 'onTouched',
  });

  const showError = (error: unknown) => {
    const details = isApiError(error) ? error.details : [];
    const known = details.filter(({ path }) => (path.split('.')[0] ?? '') in form.getValues());
    for (const { path, message } of known) {
      form.setError(path as Path<Input>, { message }, { shouldFocus: true });
    }
    if (known.length === 0) form.setError('root', { message: messageOf(error) });
  };

  const submit = form.handleSubmit(async (values) => {
    try {
      await onSubmit(values);
    } catch (error) {
      showError(error);
    }
  });

  const { errors, isSubmitting } = form.formState;
  return {
    ...form,
    errors,
    /** Spread on <Form>. */
    formProps: { onSubmit: submit, error: errors.root?.message, busy: isSubmitting },
  };
}

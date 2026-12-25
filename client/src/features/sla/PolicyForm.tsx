import {
  createSlaPolicySchema,
  SLA_HOURS_MODES,
  TICKET_PRIORITIES,
  type SlaPolicy,
  type SlaTargets,
  type TicketPriority,
} from '@deskora/shared';
import { z } from 'zod';
import { Form } from '../../components/shared/Form';
import { inputClass } from '../../components/ui/control-styles';
import { SelectField, TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { formatMinutes, parseMinutes } from '../../utils/duration';
import { PRIORITY_LABELS } from '../../utils/labels';
import { useCreatePolicyMutation, useListPoliciesQuery, useUpdatePolicyMutation } from './sla-api';

const FIELDS = ['firstResponseMinutes', 'resolutionMinutes'] as const;
const FIELD_LABELS = { firstResponseMinutes: 'First reply', resolutionMinutes: 'Resolution' };

const duration = z.string().transform((text, context) => {
  const minutes = parseMinutes(text);
  if (minutes !== null) return minutes;
  context.addIssue({ code: 'custom', message: 'Enter a time such as 30m, 4h or 1h 30m.' });
  return z.NEVER;
});
const target = z.strictObject({ firstResponseMinutes: duration, resolutionMinutes: duration });

/** Times are typed as text. After that the rules are the same as in the API. */
const policyFormSchema = z
  .strictObject({
    name: z.string(),
    hoursMode: z.enum(SLA_HOURS_MODES),
    targets: z.strictObject({ low: target, medium: target, high: target, urgent: target }),
    escalation: createSlaPolicySchema.shape.escalation,
  })
  .pipe(createSlaPolicySchema);

const textTargets = (targets: SlaTargets) =>
  Object.fromEntries(
    TICKET_PRIORITIES.map((priority) => [
      priority,
      {
        firstResponseMinutes: formatMinutes(targets[priority].firstResponseMinutes),
        resolutionMinutes: formatMinutes(targets[priority].resolutionMinutes),
      },
    ]),
  ) as Record<TicketPriority, Record<(typeof FIELDS)[number], string>>;

const ESCALATIONS = [
  ['notifyTeamLead', 'Tell the team lead'],
  ['notifyAdmins', 'Tell the owner and admins'],
  ['raisePriority', 'Raise the priority by one level, once'],
] as const;

export function PolicyForm({ policy, onDone }: { policy?: SlaPolicy; onDone: () => void }) {
  const { data: policies } = useListPoliciesQuery();
  const [create] = useCreatePolicyMutation();
  const [update] = useUpdatePolicyMutation();
  // A new policy starts as a copy of the default one, because most values stay the same.
  const start = policy ?? policies?.[0];
  const { register, errors, formProps } = useApiForm(policyFormSchema, {
    defaultValues: {
      name: policy?.name ?? '',
      hoursMode: start?.hoursMode ?? 'business',
      ...(start && { targets: textTargets(start.targets) }),
      escalation: start?.escalation ?? {
        notifyTeamLead: true,
        notifyAdmins: true,
        raisePriority: false,
      },
    },
    onSubmit: async (values) => {
      await (policy ? update({ id: policy.id, ...values }) : create(values)).unwrap();
      onDone();
    },
  });
  const problem = TICKET_PRIORITIES.flatMap((priority) =>
    FIELDS.map((field) => errors.targets?.[priority]?.[field]?.message),
  ).find(Boolean);

  return (
    <Form {...formProps} submitLabel={policy ? 'Save' : 'Create policy'} onCancel={onDone}>
      <TextField label="Name" error={errors.name?.message} {...register('name')} />
      <SelectField label="Time that counts" {...register('hoursMode')}>
        <option value="business">Business hours</option>
        <option value="calendar">Day and night</option>
      </SelectField>
      <fieldset aria-describedby="targets-note">
        <legend className="mb-1.5 font-medium">Targets</legend>
        <div className="grid grid-cols-[5rem_1fr_1fr] items-center gap-2">
          <span />
          {FIELDS.map((field) => (
            <span key={field} aria-hidden className="text-ink-muted text-xs">
              {FIELD_LABELS[field]}
            </span>
          ))}
          {TICKET_PRIORITIES.toReversed().map((priority) => (
            <div key={priority} className="contents">
              <span aria-hidden>{PRIORITY_LABELS[priority]}</span>
              {FIELDS.map((field) => (
                <input
                  key={field}
                  aria-label={`${PRIORITY_LABELS[priority]}: ${FIELD_LABELS[field]}`}
                  aria-invalid={errors.targets?.[priority]?.[field] ? true : undefined}
                  autoComplete="off"
                  className={inputClass}
                  {...register(`targets.${priority}.${field}`)}
                />
              ))}
            </div>
          ))}
        </div>
        <p
          id="targets-note"
          role={problem ? 'alert' : undefined}
          className={`mt-1.5 ${problem ? 'text-danger' : 'text-ink-muted'}`}
        >
          {problem ?? 'Write a time as 30m, 4h or 1h 30m.'}
        </p>
      </fieldset>
      <fieldset>
        <legend className="mb-1.5 font-medium">When a target is missed</legend>
        {ESCALATIONS.map(([key, label]) => (
          <label key={key} className="flex min-h-8 cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              className="accent-accent size-4"
              {...register(`escalation.${key}`)}
            />
            {label}
          </label>
        ))}
      </fieldset>
    </Form>
  );
}

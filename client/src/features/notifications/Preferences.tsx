import {
  NOTIFICATION_TYPES,
  notificationPreferencesSchema,
  type NotificationPreferences,
  type NotificationType,
} from '@deskora/shared';
import { Form } from '../../components/shared/Form';
import { Section } from '../../components/shared/Page';
import { ErrorState, Splash } from '../../components/shared/states';
import { useApiForm } from '../../hooks/use-api-form';
import { useToast } from '../../hooks/use-toast';
import { useWorkspace } from '../workspace/workspace-context';
import { useGetPreferencesQuery, useSavePreferencesMutation } from './notification-api';

const LABELS: Record<NotificationType, string> = {
  ticket_assigned: 'A ticket is assigned to you',
  customer_replied: 'A customer replies to your ticket',
  ticket_created: 'Your team gets a new ticket',
  sla_warning: 'A deadline comes close',
  sla_breached: 'A deadline is missed',
};
const CHANNELS = [
  ['inApp', 'Here'],
  ['email', 'Email'],
] as const;

/** What this person hears about in this workspace. */
export function Preferences() {
  const { workspace } = useWorkspace();
  const { data, error, refetch } = useGetPreferencesQuery();
  return (
    <Section title="What you hear about" description={`Only for ${workspace.name}.`}>
      {data ? (
        <PreferencesForm preferences={data} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <Splash />
      )}
    </Section>
  );
}

function PreferencesForm({ preferences }: { preferences: NotificationPreferences }) {
  const [save] = useSavePreferencesMutation();
  const toast = useToast();
  const { register, formProps } = useApiForm(notificationPreferencesSchema, {
    defaultValues: preferences,
    onSubmit: async (values) => {
      await save(values).unwrap();
      toast.success('Your choice is saved.');
    },
  });
  return (
    <Form {...formProps} submitLabel="Save">
      <table className="w-full text-left">
        <thead className="text-ink-muted text-xs">
          <tr>
            <th className="font-medium">Event</th>
            {CHANNELS.map(([channel, label]) => (
              <th key={channel} className="w-16 text-center font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {NOTIFICATION_TYPES.map((type) => (
            <tr key={type}>
              <th className="py-1.5 font-normal">{LABELS[type]}</th>
              {CHANNELS.map(([channel, label]) => (
                <td key={channel} className="w-16">
                  <input
                    type="checkbox"
                    aria-label={`${LABELS[type]}: ${label}`}
                    className="accent-accent mx-auto block size-4"
                    {...register(`${type}.${channel}`)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Form>
  );
}

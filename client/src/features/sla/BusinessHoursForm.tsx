import { setBusinessHoursSchema, type BusinessHours, type Workspace } from '@deskora/shared';
import { Plus, X } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { Form } from '../../components/shared/Form';
import { Button } from '../../components/ui/Button';
import { inlineSelectClass } from '../../components/ui/control-styles';
import { useToast } from '../../hooks/use-toast';
import { messageOf } from '../../services/api-error';
import { useSetBusinessHoursMutation } from '../workspace/workspace-api';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

type Period = BusinessHours[number];

/** A time field cannot show 24:00. As the end of a period, 00:00 can only mean midnight. */
const toField = (end: string) => (end === '24:00' ? '00:00' : end);
const fromField = (end: string) => (end === '00:00' ? '24:00' : end);

export function BusinessHoursForm({ workspace }: { workspace: Workspace }) {
  const [periods, setPeriods] = useState<Period[]>(workspace.businessHours);
  const [error, setError] = useState<string>();
  const [save, { isLoading }] = useSetBusinessHoursMutation();
  const toast = useToast();

  const change = (period: Period, changes: Partial<Period>) =>
    setPeriods((all) => all.map((item) => (item === period ? { ...item, ...changes } : item)));
  const remove = (period: Period) => setPeriods((all) => all.filter((item) => item !== period));
  const add = (weekday: number, isFirst: boolean) =>
    setPeriods((all) => [
      ...all,
      {
        weekday,
        ...(isFirst ? { start: '09:00', end: '18:00' } : { start: '19:00', end: '21:00' }),
      },
    ]);

  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    const parsed = setBusinessHoursSchema.safeParse({ businessHours: periods });
    if (!parsed.success) {
      const [issue] = parsed.error.issues;
      const index = issue?.path[1];
      const day = typeof index === 'number' ? DAYS[(periods[index]?.weekday ?? 1) - 1] : undefined;
      setError([day, issue?.message].filter(Boolean).join(': '));
      return;
    }
    try {
      setError(undefined);
      await save({ workspaceId: workspace.id, ...parsed.data }).unwrap();
      toast.success('Business hours saved.');
    } catch (failure) {
      setError(messageOf(failure));
    }
  }

  return (
    <Form onSubmit={submit} error={error} submitLabel="Save hours" busy={isLoading}>
      <ul className="divide-line divide-y">
        {DAYS.map((day, index) => {
          const weekday = index + 1;
          const own = periods.filter((period) => period.weekday === weekday);
          return (
            <li key={day} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-2.5">
              <span className="w-24 pt-2 font-medium">{day}</span>
              <div className="flex-1 space-y-2">
                {own.length === 0 && <p className="text-ink-muted pt-2">Closed</p>}
                {own.map((period, position) => (
                  <div key={position} className="flex items-center gap-2">
                    <input
                      type="time"
                      required
                      aria-label={`${day}: opens`}
                      value={period.start}
                      onChange={(event) => change(period, { start: event.target.value })}
                      className={inlineSelectClass}
                    />
                    <span aria-hidden>to</span>
                    <input
                      type="time"
                      required
                      aria-label={`${day}: closes`}
                      value={toField(period.end)}
                      onChange={(event) => change(period, { end: fromField(event.target.value) })}
                      className={inlineSelectClass}
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`${day}: remove ${period.start} to ${period.end}`}
                      onClick={() => remove(period)}
                    >
                      <X aria-hidden className="size-4" />
                    </Button>
                  </div>
                ))}
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="mt-0.5"
                aria-label={`${day}: add hours`}
                onClick={() => add(weekday, own.length === 0)}
              >
                <Plus aria-hidden className="size-4" />
                Add hours
              </Button>
            </li>
          );
        })}
      </ul>
    </Form>
  );
}

import { rateTicketSchema, type PortalTicket, type RatingScore } from '@deskora/shared';
import { useState } from 'react';
import { Section } from '../../components/shared/Page';
import { Stars } from '../../components/ui/Stars';
import { TextAreaField } from '../../components/ui/Field';
import { Form } from '../../components/shared/Form';
import { useApiForm } from '../../hooks/use-api-form';
import { portalApi } from './portal-api';

const SCORES: [RatingScore, string][] = [
  [1, 'Very bad'],
  [2, 'Bad'],
  [3, 'Okay'],
  [4, 'Good'],
  [5, 'Very good'],
];

/** Offered once a ticket is solved. A rating is final. */
export function RatingSection({ ticket }: { ticket: PortalTicket }) {
  const { rating, canRate } = ticket;
  if (rating) {
    return (
      <Section title="Your rating">
        <Stars score={rating.score} />
        {rating.comment && <p className="mt-2 break-words whitespace-pre-wrap">{rating.comment}</p>}
        <p className="text-ink-muted mt-2 text-sm">Thank you for telling us.</p>
      </Section>
    );
  }
  return canRate ? <RatingForm ticketId={ticket.id} /> : null;
}

function RatingForm({ ticketId }: { ticketId: string }) {
  const [rate] = portalApi.useRateTicketMutation();
  const [score, setScore] = useState<RatingScore | null>(null);
  const { register, setValue, errors, formProps } = useApiForm(rateTicketSchema, {
    defaultValues: { comment: '' },
    onSubmit: ({ score, comment }) =>
      rate({ ticketId, input: { score, ...(comment && { comment }) } }).unwrap(),
  });
  return (
    <Section title="How did we do?" description="Your rating goes to the team.">
      <Form {...formProps} submitLabel="Send rating">
        <fieldset aria-describedby={errors.score && 'score-error'}>
          <legend className="sr-only">Your rating</legend>
          <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
            {SCORES.map(([value, label]) => (
              <label
                key={value}
                className="border-line has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:outline-accent rounded-control flex cursor-pointer flex-col items-center gap-0.5 border px-1 py-2.5 text-center has-focus-visible:outline-2"
              >
                <input
                  type="radio"
                  name="score"
                  value={value}
                  checked={score === value}
                  onChange={() => {
                    setScore(value);
                    setValue('score', value, { shouldValidate: true });
                  }}
                  className="sr-only"
                />
                <span className="text-lg font-semibold">{value}</span>
                <span className="text-ink-muted text-xs">{label}</span>
              </label>
            ))}
          </div>
          {errors.score && (
            <p id="score-error" className="text-danger mt-1.5">
              {errors.score.message}
            </p>
          )}
        </fieldset>
        {score !== null && (
          <TextAreaField
            label="Anything to add? (optional)"
            rows={3}
            error={errors.comment?.message}
            {...register('comment')}
          />
        )}
      </Form>
    </Section>
  );
}

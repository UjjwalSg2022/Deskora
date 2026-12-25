/** The same definitions as in docs/analytics.md. */
const TERMS = {
  created: ['Created', 'Tickets that were created in the period. Deleted tickets never count.'],
  solved: [
    'Solved',
    'Tickets that were solved in the period, also if they were created earlier. A ticket that was opened again is not solved.',
  ],
  reply: [
    'First reply',
    'Time from the ticket to the first public answer by staff, for tickets created in the period. Nights and weekends count.',
  ],
  solving: [
    'Time to solve',
    'Time from the ticket to its solution, for tickets solved in the period. Nights and weekends count.',
  ],
  median: [
    'Median',
    'Half of the tickets took less time, and half took more. One very slow ticket does not change it much.',
  ],
  promises: [
    'In time',
    'SLA promises that were kept, out of all that were kept or broken, for tickets created in the period. A promise that is still open does not count yet.',
  ],
  satisfaction: ['Satisfaction', 'Ratings of 4 or 5, out of all ratings given in the period.'],
  agentCredit: [
    'Who gets the credit',
    'A solved ticket counts for the agent who had it when it was solved. Created tickets, first replies and promises count for the agent who has the ticket now.',
  ],
  teamCredit: [
    'Which team gets the credit',
    'A solved ticket counts for the team that had it when it was solved. Created tickets, first replies and promises count for the team that has the ticket now.',
  ],
} satisfies Record<string, [string, string]>;
export type Term = keyof typeof TERMS;

export function Definitions({ terms }: { terms: Term[] }) {
  return (
    <details className="mt-6">
      <summary className="text-ink-muted hover:text-ink w-fit cursor-pointer font-medium">
        How these numbers are counted
      </summary>
      <dl className="mt-3 grid max-w-3xl gap-3">
        {terms.map((term) => {
          const [name, meaning] = TERMS[term];
          return (
            <div key={term}>
              <dt className="font-medium">{name}</dt>
              <dd className="text-ink-muted mt-0.5 leading-5">{meaning}</dd>
            </div>
          );
        })}
      </dl>
    </details>
  );
}

import type { TicketPriority, TicketStatus } from '@deskora/shared';
import { Link } from 'react-router';
import { Logo } from '../../components/shared/Logo';
import { buttonClass } from '../../components/ui/button-styles';
import { useAppSelector } from '../../hooks/store';
import { useTitle } from '../../hooks/use-title';
import { HOME } from '../auth/redirects';
import { PriorityLabel, StatusBadge } from '../tickets/badges';

const SAMPLE: [number, string, string, TicketStatus, TicketPriority][] = [
  [1048, 'Payment failed but the money was taken', 'Meera Shah', 'open', 'urgent'],
  [1047, 'Invoice shows the old address', 'Tom Becker', 'in_progress', 'high'],
  [1045, 'How do I add a second user?', 'Aiko Mori', 'pending', 'medium'],
  [1042, 'Parcel arrived without the charger', 'Luis Ortega', 'resolved', 'medium'],
];

const POINTS = [
  [
    'One queue for each team',
    'A ticket goes to the right team by its category. Agents see their own work, and nothing else.',
  ],
  [
    'Two people never claim the same ticket',
    'Whoever claims a ticket first has it. The second person is told, and nothing is overwritten.',
  ],
  [
    'A history that nobody can edit',
    'Every change of status, agent and priority is kept with the name and the time.',
  ],
];

export function LandingPage() {
  useTitle('Customer support in one workspace');
  const signedIn = useAppSelector((state) => state.session.status === 'signedIn');
  return (
    <div className="mx-auto max-w-5xl px-5 sm:px-8">
      <header className="flex h-16 items-center justify-between">
        <Logo />
        {signedIn ? (
          <Link to={HOME} className={buttonClass()}>
            Open Deskora
          </Link>
        ) : (
          <Link to="/login" className={buttonClass({ variant: 'ghost' })}>
            Log in
          </Link>
        )}
      </header>
      <main>
        <div className="max-w-2xl pt-14 pb-10 sm:pt-20">
          <h1 className="text-4xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">
            Every customer question has an owner
          </h1>
          <p className="text-ink-muted mt-5 max-w-xl text-lg leading-7">
            Deskora puts the requests of your customers in one queue, gives each one to a person,
            and shows what is still waiting.
          </p>
          {!signedIn && (
            <Link to="/register" className={`${buttonClass()} mt-7 h-11 px-5 text-base`}>
              Create your workspace
            </Link>
          )}
        </div>
        <figure
          aria-label="Example of a ticket queue"
          className="border-line bg-surface rounded-card overflow-hidden border"
        >
          {SAMPLE.map(([number, subject, customer, status, priority]) => (
            <div
              key={number}
              className="border-line flex items-center gap-4 border-b px-4 py-3.5 last:border-b-0 sm:px-5"
            >
              <span className="text-ink-muted hidden tabular-nums sm:inline">#{number}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{subject}</span>
                <span className="text-ink-muted">{customer}</span>
              </span>
              <span className="hidden w-24 sm:block">
                <PriorityLabel priority={priority} />
              </span>
              <span className="flex justify-end sm:w-28">
                <StatusBadge status={status} />
              </span>
            </div>
          ))}
        </figure>
        <ul className="grid gap-8 py-14 sm:grid-cols-3">
          {POINTS.map(([title, text]) => (
            <li key={title}>
              <h2 className="text-base font-semibold text-balance">{title}</h2>
              <p className="text-ink-muted mt-2 leading-6">{text}</p>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

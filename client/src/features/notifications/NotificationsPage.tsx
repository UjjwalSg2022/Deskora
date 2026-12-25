import type { Notification, NotificationType } from '@deskora/shared';
import {
  AlarmClock,
  Bell,
  MessageSquare,
  Ticket,
  TriangleAlert,
  UserRoundCheck,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Card, Page } from '../../components/shared/Page';
import { EmptyState, ErrorState } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { useToast } from '../../hooks/use-toast';
import { formatAgo, formatDateTime } from '../../utils/format';
import { usePolling } from '../live/live-context';
import { PROMISE_LABELS } from '../sla/ticket-clocks';
import { useWorkspace } from '../workspace/workspace-context';
import {
  useCountUnreadQuery,
  useListNotificationsInfiniteQuery,
  useReadAllNotificationsMutation,
  useReadNotificationMutation,
} from './notification-api';
import { Preferences } from './Preferences';

const LOOKS: Record<NotificationType, [LucideIcon, string]> = {
  ticket_assigned: [UserRoundCheck, 'text-accent'],
  customer_replied: [MessageSquare, 'text-info'],
  ticket_created: [Ticket, 'text-ink-muted'],
  sla_warning: [AlarmClock, 'text-warning'],
  sla_breached: [TriangleAlert, 'text-danger'],
};

export function NotificationsPage() {
  const [onlyUnread, setOnlyUnread] = useState(false);
  const polling = usePolling();
  const { data: unread = 0 } = useCountUnreadQuery(undefined, polling);
  const { currentData, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useListNotificationsInfiniteQuery({ unread: onlyUnread }, polling);
  const [readAll, { isLoading }] = useReadAllNotificationsMutation();
  const toast = useToast();
  const notifications = currentData?.pages.flatMap((page) => page.data);

  return (
    <Page
      title="Notifications"
      width="narrow"
      actions={
        <Button
          variant="secondary"
          disabled={unread === 0}
          busy={isLoading}
          onClick={() => void readAll().unwrap().catch(toast.error)}
        >
          Mark all as read
        </Button>
      }
    >
      <label className="mb-3 inline-flex min-h-8 cursor-pointer items-center gap-2.5">
        <input
          type="checkbox"
          checked={onlyUnread}
          onChange={(event) => setOnlyUnread(event.target.checked)}
          className="accent-accent size-4"
        />
        Only unread
      </label>
      <div className="mb-7">
        <Card>
          {!notifications &&
            (error ? (
              <ErrorState error={error} onRetry={() => void refetch()} />
            ) : (
              <SkeletonRows label="Loading notifications" rows={5} />
            ))}
          {notifications?.length === 0 && (
            <EmptyState
              icon={Bell}
              title={onlyUnread ? 'You have read everything' : 'No notifications yet'}
              description="News about your tickets and their deadlines appears here."
            />
          )}
          <ul aria-label="Notifications" className="divide-line divide-y">
            {notifications?.map((item) => (
              <li key={item.id}>
                <Item notification={item} />
              </li>
            ))}
          </ul>
        </Card>
        {hasNextPage && (
          <div className="mt-3 text-center">
            <Button
              variant="secondary"
              size="sm"
              busy={isFetchingNextPage}
              onClick={() => void fetchNextPage()}
            >
              Show earlier notifications
            </Button>
          </div>
        )}
      </div>
      <Preferences />
    </Page>
  );
}

function describe({ type, target }: Notification): string {
  const promise = target ? PROMISE_LABELS[target] : 'A promise';
  switch (type) {
    case 'ticket_assigned':
      return 'Assigned to you';
    case 'customer_replied':
      return 'The customer replied';
    case 'ticket_created':
      return 'New ticket for your team';
    case 'sla_warning':
      return `${promise} is due soon`;
    case 'sla_breached':
      return `${promise} is overdue`;
  }
}

function Item({ notification }: { notification: Notification }) {
  const { id, type, ticket, readAt, createdAt } = notification;
  const { to } = useWorkspace();
  const [read] = useReadNotificationMutation();
  const [Icon, colour] = LOOKS[type];
  const isUnread = readAt === null;
  return (
    <Link
      to={to(`tickets/${ticket.number}`)}
      // Opening the ticket does the same, but not when it is out of sight for this person.
      onClick={() => {
        if (isUnread) void read(id);
      }}
      className="hover:bg-canvas flex items-start gap-3 px-4 py-3 focus-visible:-outline-offset-2"
    >
      <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${colour}`} />
      <span className="min-w-0 flex-1">
        <span className={`block ${isUnread ? 'font-semibold' : ''}`}>
          {describe(notification)}
          {isUnread && <span className="sr-only">, unread</span>}
        </span>
        <span className="text-ink-muted block truncate">
          #{ticket.number} {ticket.subject}
        </span>
      </span>
      <time
        dateTime={createdAt}
        title={formatDateTime(createdAt)}
        className="text-ink-muted shrink-0 text-xs leading-5"
      >
        {formatAgo(createdAt)}
      </time>
      <span
        aria-hidden
        className={`mt-1.5 size-2 shrink-0 rounded-full ${isUnread ? 'bg-accent' : ''}`}
      />
    </Link>
  );
}

import type { PortalNotification } from '@deskora/shared';
import { Bell, CircleDot, MessageSquare } from 'lucide-react';
import { Link } from 'react-router';
import { Card } from '../../components/shared/Page';
import { EmptyState, ErrorState } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { useToast } from '../../hooks/use-toast';
import { formatAgo } from '../../utils/format';
import { STATUS_LABELS } from '../../utils/labels';
import { portalApi } from './portal-api';
import { usePortal } from './portal-context';
import { usePortalPolling } from './portal-live';
import { PortalPage } from './PortalPage';

export function PortalNotificationsPage() {
  const polling = usePortalPolling();
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } =
    portalApi.useListNotificationsInfiniteQuery(undefined, polling);
  const { data: unread = 0 } = portalApi.useCountUnreadQuery(undefined, polling);
  const [readAll, { isLoading }] = portalApi.useReadAllNotificationsMutation();
  const toast = useToast();
  const items = data?.pages.flatMap((page) => page.data);
  return (
    <PortalPage
      title="Notifications"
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
      <Card>
        {!items &&
          (error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <SkeletonRows label="Loading notifications" rows={4} />
          ))}
        {items?.length === 0 && (
          <EmptyState
            icon={Bell}
            title="No notifications yet"
            description="News about your requests appears here."
          />
        )}
        <ul aria-label="Notifications" className="divide-line divide-y">
          {items?.map((item) => (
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
            busy={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            Show earlier notifications
          </Button>
        </div>
      )}
    </PortalPage>
  );
}

function Item({ notification }: { notification: PortalNotification }) {
  const { id, type, ticket, status, readAt, createdAt } = notification;
  const { to } = usePortal();
  const [read] = portalApi.useReadNotificationMutation();
  const isUnread = readAt === null;
  const Icon = type === 'agent_replied' ? MessageSquare : CircleDot;
  return (
    <Link
      to={to(`tickets/${ticket.id}`)}
      onClick={() => {
        if (isUnread) void read(id);
      }}
      className="hover:bg-canvas flex items-start gap-3 px-4 py-3.5 focus-visible:-outline-offset-2"
    >
      <Icon aria-hidden className="text-accent mt-1 size-4 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className={`block ${isUnread ? 'font-semibold' : ''}`}>
          {type === 'agent_replied'
            ? 'The team answered'
            : `Your request is now: ${status ? STATUS_LABELS[status] : 'changed'}`}
          {isUnread && <span className="sr-only">, unread</span>}
        </span>
        <span className="text-ink-muted block truncate text-[15px]">
          #{ticket.number} {ticket.subject}
        </span>
      </span>
      <time dateTime={createdAt} className="text-ink-muted shrink-0 text-sm leading-6">
        {formatAgo(createdAt)}
      </time>
    </Link>
  );
}

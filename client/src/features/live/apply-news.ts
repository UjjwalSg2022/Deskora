import type { TicketEvent } from '@deskora/shared';
import type { AppStore } from '../../app/store';
import { baseApi } from '../../services/base-api';
import { messageArrived } from '../conversations/conversation-api';
import { memberApi } from '../members/member-api';
import { markAsRead, ticketApi } from '../tickets/ticket-api';
import type { StaffSocket } from './staff-socket';
import { throttle } from './throttle';

/** A busy workspace changes many times a second, but nobody can read that fast. */
const LIST_REFRESH_MS = 2_000;

/**
 * Brings what the server announces into the loaded data. Most news only says what to load
 * again, so every answer still passes the access checks of the API.
 */
export function applyNews(socket: StaffSocket, store: AppStore) {
  const { dispatch } = store;
  const lists = throttle(
    () => dispatch(baseApi.util.invalidateTags(['TicketList'])),
    LIST_REFRESH_MS,
  );
  const members = throttle(
    () => dispatch(baseApi.util.invalidateTags(['Member'])),
    LIST_REFRESH_MS,
  );
  const reload = ({ ticketId, number }: Pick<TicketEvent, 'ticketId' | 'number'>) =>
    dispatch(
      baseApi.util.invalidateTags([
        { type: 'Ticket', id: number },
        { type: 'Activity', id: ticketId },
      ]),
    );

  socket.on('ticket.created', (news) => {
    lists.call();
    // Someone may be looking at its address already, and see that it does not exist.
    reload(news);
  });
  socket.on('ticket.updated', (news) => {
    lists.call();
    const { data } = ticketApi.endpoints.getTicket.select(news.number)(store.getState());
    // A new message changes the lists, but not the version. Then the page is up to date.
    if (!data || data.version < news.version) reload(news);
  });
  socket.on('ticket.removed', (news) => {
    lists.call();
    reload(news);
  });
  socket.on('message.created', (message) => void dispatch(messageArrived(message)));
  socket.on('ticket.read', ({ ticketId }) => void dispatch(markAsRead(ticketId)));
  socket.on('notification.created', ({ type, ticket }) => {
    dispatch(baseApi.util.invalidateTags(['Notification']));
    if (type !== 'sla_warning' && type !== 'sla_breached') return;
    // Only the clock moved. That is no new version, so nothing else announces it.
    lists.call();
    reload({ ticketId: ticket.id, number: ticket.number });
  });
  socket.on(
    'notifications.read',
    () => void dispatch(baseApi.util.invalidateTags(['Notification'])),
  );
  socket.on('presence.changed', ({ person, presence }) => {
    if (person.kind !== 'staff') return;
    let isKnown = false;
    const loaded = memberApi.util.selectInvalidatedBy(store.getState(), ['Member']);
    for (const { endpointName, originalArgs } of loaded) {
      if (endpointName !== 'listMembers') continue;
      dispatch(
        memberApi.util.updateQueryData('listMembers', originalArgs as never, ({ data }) => {
          const member = data.find(({ id }) => id === person.id);
          if (!member) return;
          isKnown = true;
          member.presence = presence;
        }),
      );
    }
    // Someone who has just joined is not in any list yet.
    if (!isKnown && presence === 'online') members.call();
  });
  return {
    stop: () => {
      lists.cancel();
      members.cancel();
    },
  };
}

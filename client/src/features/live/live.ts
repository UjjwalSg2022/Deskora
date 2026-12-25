import type { AppStore } from '../../app/store';
import { baseApi } from '../../services/base-api';
import { authApi } from '../auth/auth-api';
import { applyNews } from './apply-news';
import { keepConnected, type Live } from './connection';
import { createStaffSocket, type StaffSocket } from './staff-socket';

/** The live connection of one tab to one workspace. */
export function createLive(store: AppStore, organizationId: string): Live<StaffSocket> {
  const { dispatch } = store;
  const session = () => store.getState().session;
  const socket = createStaffSocket(() => session().accessToken);
  const news = applyNews(socket, store);

  return keepConnected({
    socket,
    tokenNow: () => (session().workspaceId === organizationId ? session().accessToken : null),
    renewToken: () =>
      dispatch(authApi.endpoints.startSession.initiate(undefined, { track: false })),
    watchSession: (onChange) => store.subscribe(onChange),
    onConnected: (isAgain) =>
      dispatch(
        baseApi.util.invalidateTags(
          isAgain
            ? ['Ticket', 'TicketList', 'Activity', 'Message', 'Member', 'Notification']
            : ['TicketList', 'Member', 'Notification'],
        ),
      ),
    onAccessChanged: () => dispatch(baseApi.util.invalidateTags(['Me'])),
    noAccess: 'WORKSPACE_ACCESS_DENIED',
    onStop: news.stop,
  });
}

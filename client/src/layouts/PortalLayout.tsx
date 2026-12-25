import { Bell, CircleUser, LogOut } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Provider } from 'react-redux';
import { Link, NavLink, Outlet, ScrollRestoration, useNavigate, useParams } from 'react-router';
import { MessagePage } from '../components/shared/MessagePage';
import { ErrorState, Splash } from '../components/shared/states';
import { Alert } from '../components/ui/Alert';
import { Avatar } from '../components/ui/Avatar';
import { buttonClass } from '../components/ui/button-styles';
import { Menu, MenuItem, MenuLabel } from '../components/ui/Menu';
import { Toaster } from '../components/ui/Toaster';
import { useGetPortalQuery } from '../features/portal/help-api';
import { portalApi, useStartPortalSession } from '../features/portal/portal-api';
import { PortalContext, usePortal, type Portal } from '../features/portal/portal-context';
import { usePortalLive, usePortalPolling } from '../features/portal/portal-live';
import { createPortalStore, usePortalSelector } from '../features/portal/portal-store';
import { PortalLiveProvider } from '../features/portal/PortalLiveProvider';
import { TitlePlace } from '../hooks/use-title';
import { useToast } from '../hooks/use-toast';
import { hasCode } from '../services/api-error';

/** Everything that customers see: the help center, their tickets and their account. */
export function PortalLayout() {
  const { orgSlug = '' } = useParams();
  return <PortalOf key={orgSlug} slug={orgSlug} />;
}

function PortalOf({ slug }: { slug: string }) {
  const [store] = useState(() => createPortalStore(slug));
  return (
    <Provider store={store}>
      <PortalGate />
      <Toaster />
    </Provider>
  );
}

function PortalGate() {
  const { data, error, refetch } = useGetPortalQuery();
  const starting = usePortalSelector((state) => state.portalSession.status === 'starting');
  const [start] = useStartPortalSession();
  const exists = data !== undefined;
  useEffect(() => {
    if (exists && starting) void start();
  }, [exists, starting, start]);

  const portal = useMemo(
    (): Portal | null =>
      data ? { ...data, to: (path) => `/portal/${data.slug}${path ? `/${path}` : ''}` } : null,
    [data],
  );

  // Checked first, because the company may close its portal while someone is in it.
  if (hasCode(error, 'NOT_FOUND')) {
    return (
      <MessagePage
        title="This help center does not exist"
        description="The address may be mistyped, or the company has closed it. Ask the company how to reach them."
        action={null}
      />
    );
  }
  if (!portal) {
    return (
      <main className="grid min-h-dvh place-items-center">
        {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />}
      </main>
    );
  }
  return (
    <PortalContext value={portal}>
      <TitlePlace value={portal.name}>
        <PortalLiveProvider>
          <Shell />
        </PortalLiveProvider>
      </TitlePlace>
    </PortalContext>
  );
}

const linkClass = ({ isActive }: { isActive: boolean }) =>
  'rounded-control inline-flex h-10 items-center px-2.5 font-medium sm:px-3 ' +
  (isActive ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:text-ink');

function Shell() {
  const { name, to } = usePortal();
  const status = usePortalSelector((state) => state.portalSession.status);
  const live = usePortalLive();
  return (
    // Customers read more than they click, often on a phone, so the text is larger.
    <div className="flex min-h-dvh flex-col text-base">
      <a
        href="#content"
        className="bg-surface shadow-overlay rounded-control sr-only z-60 px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <header className="border-line bg-surface sticky top-0 z-30 border-b">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 px-4 py-2 sm:px-6">
          <Link
            to={to()}
            className="rounded-control flex h-10 min-w-0 flex-1 items-center gap-2.5 font-semibold sm:flex-none"
          >
            <span
              aria-hidden
              className="bg-accent rounded-control grid size-8 shrink-0 place-items-center text-sm text-white uppercase"
            >
              {[...name][0]}
            </span>
            <span className="truncate">{name}</span>
          </Link>
          <nav
            aria-label="Main"
            className="order-last flex w-full gap-1 text-[15px] sm:order-none sm:w-auto sm:flex-1"
          >
            <NavLink to={to()} end className={linkClass}>
              Help center
            </NavLink>
            <NavLink to={to('tickets')} className={linkClass}>
              My requests
            </NavLink>
          </nav>
          {status === 'signedIn' && <Account />}
          {status === 'signedOut' && (
            <Link to={to('login')} className={buttonClass({ variant: 'secondary' })}>
              Log in
            </Link>
          )}
        </div>
      </header>
      <main id="content" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        {live.status === 'paused' && live.socket && (
          <div className="mx-auto w-full max-w-5xl px-4 pt-4 sm:px-6">
            <Alert tone="info">
              Live updates are paused. New answers appear with a delay of up to 30 seconds.
            </Alert>
          </div>
        )}
        <Outlet />
      </main>
      <footer className="text-ink-muted border-line border-t py-5 text-center text-sm">
        {name} uses Deskora for support
      </footer>
      <ScrollRestoration />
    </div>
  );
}

function Account() {
  const { to } = usePortal();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: profile } = portalApi.useGetProfileQuery();
  const { data: unread = 0 } = portalApi.useCountUnreadQuery(undefined, usePortalPolling());
  const [logout] = portalApi.useLogoutMutation();
  return (
    <div className="flex items-center gap-1">
      <Link
        to={to('notifications')}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        className={`${buttonClass({ variant: 'ghost', size: 'icon' })} relative size-10`}
      >
        <Bell aria-hidden className="size-5" />
        {unread > 0 && (
          <span aria-hidden className="bg-accent absolute top-2 right-2 size-2 rounded-full" />
        )}
      </Link>
      <Menu
        align="end"
        trigger={
          <button
            type="button"
            className="hover:bg-neutral-soft rounded-control grid size-10 cursor-pointer place-items-center"
          >
            <Avatar name={profile?.name ?? ''} />
            <span className="sr-only">Your account</span>
          </button>
        }
      >
        {profile && <MenuLabel>{profile.email}</MenuLabel>}
        <MenuItem onSelect={() => void navigate(to('account'))}>
          <CircleUser aria-hidden className="size-4" />
          My account
        </MenuItem>
        <MenuItem onSelect={() => void logout().unwrap().catch(toast.error)}>
          <LogOut aria-hidden className="size-4" />
          Log out
        </MenuItem>
      </Menu>
    </div>
  );
}

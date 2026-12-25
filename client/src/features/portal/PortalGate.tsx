import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation, type Location } from 'react-router';
import { ErrorState, Splash } from '../../components/shared/states';
import { useStartPortalSession } from './portal-api';
import { usePortal } from './portal-context';
import { usePortalSelector } from './portal-store';

/** Pages of the help center do not wait for this, because everybody can read them. */
function WhenKnown({ children }: { children: ReactNode }) {
  const starting = usePortalSelector((state) => state.portalSession.status === 'starting');
  const [start, { error }] = useStartPortalSession();
  if (!starting) return children;
  return error ? <ErrorState error={error} onRetry={() => void start()} /> : <Splash />;
}

/** Guards the tickets and the account. The API checks every request itself. */
export const RequireCustomer = () => (
  <WhenKnown>
    <Customer />
  </WhenKnown>
);
function Customer() {
  const { to } = usePortal();
  const { status, reason } = usePortalSelector((state) => state.portalSession);
  const { pathname, search } = useLocation();
  if (status === 'signedIn') return <Outlet />;
  const state = reason === 'logout' ? null : { from: { pathname, search } };
  return <Navigate to={to('login')} replace state={state} />;
}

/** Login and sign-up. */
export const RequireGuest = () => (
  <WhenKnown>
    <Guest />
  </WhenKnown>
);
function Guest() {
  const { to } = usePortal();
  const signedIn = usePortalSelector((state) => state.portalSession.status === 'signedIn');
  const { state } = useLocation() as { state: { from?: Partial<Location> } | null };
  return signedIn ? <Navigate to={state?.from ?? to('tickets')} replace /> : <Outlet />;
}

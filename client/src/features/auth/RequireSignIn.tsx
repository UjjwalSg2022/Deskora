import { Navigate, Outlet, useLocation } from 'react-router';
import { useAppSelector } from '../../hooks/store';

/** Guards the pages below it. This is for convenience: the API checks every request itself. */
export function RequireSignIn() {
  const { status, reason } = useAppSelector((state) => state.session);
  const { pathname, search, hash } = useLocation();
  if (status === 'signedIn') return <Outlet />;
  // After a deliberate logout, the next person should not land on the last page.
  const state = reason === 'logout' ? null : { from: { pathname, search, hash } };
  return <Navigate to="/login" replace state={state} />;
}

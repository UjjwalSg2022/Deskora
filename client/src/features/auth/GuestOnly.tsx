import { Navigate, Outlet } from 'react-router';
import { useAppSelector } from '../../hooks/store';
import { useReturnTo } from './redirects';

/** Login and sign-up. Logging in makes this redirect to the page that was asked for. */
export function GuestOnly() {
  const signedIn = useAppSelector((state) => state.session.status === 'signedIn');
  const returnTo = useReturnTo();
  return signedIn ? <Navigate to={returnTo} replace /> : <Outlet />;
}

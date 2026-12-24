import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { ErrorState, Splash } from '../../components/shared/states';
import { Toaster } from '../../components/ui/Toaster';
import { useAppSelector } from '../../hooks/store';
import { useStartSessionMutation } from './auth-api';

/** Waits until it is known whether this browser is signed in, then shows the page. */
export function SessionGate() {
  const starting = useAppSelector((state) => state.session.status === 'starting');
  const [start, { error }] = useStartSessionMutation();

  useEffect(() => {
    if (starting) void start();
  }, [starting, start]);

  if (starting) {
    return (
      <main className="grid min-h-dvh place-items-center">
        {error ? <ErrorState error={error} onRetry={() => void start()} /> : <Splash />}
      </main>
    );
  }
  return (
    <>
      <Outlet />
      <Toaster />
    </>
  );
}

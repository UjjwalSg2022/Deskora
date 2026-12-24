import { Navigate } from 'react-router';
import { ErrorState, Splash } from '../../components/shared/states';
import { useGetMeQuery } from '../auth/auth-api';

/** Opens the last used workspace, or the page to create the first one. */
export function AppHome() {
  const { currentData: me, error, refetch } = useGetMeQuery();
  if (!me) {
    return (
      <main className="grid min-h-dvh place-items-center">
        {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />}
      </main>
    );
  }
  const workspace = me.workspaces.find(({ id }) => id === me.activeWorkspaceId) ?? me.workspaces[0];
  return <Navigate to={workspace ? `/app/${workspace.slug}` : '/workspaces/new'} replace />;
}

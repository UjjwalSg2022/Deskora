import type { CurrentUser } from '@deskora/shared';
import { useEffect, useMemo, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { MessagePage } from '../../components/shared/MessagePage';
import { ErrorState, Splash } from '../../components/shared/states';
import { TextLink } from '../../components/shared/TextLink';
import { useAppSelector } from '../../hooks/store';
import { useGetMeQuery, useSwitchWorkspaceMutation } from '../auth/auth-api';
import { ClosedWorkspace } from './ClosedWorkspace';
import { WorkspaceContext, type OpenWorkspace } from './workspace-context';

const FullPage = ({ children }: { children: ReactNode }) => (
  <main className="grid min-h-dvh place-items-center">{children}</main>
);

/**
 * The address decides which workspace a tab shows. If the access token belongs to another
 * one, this first asks the API for a token for the right one. Pages below never render
 * with the data or the rights of a different workspace.
 */
export function WorkspaceGate({ children }: { children: ReactNode }) {
  const { orgSlug } = useParams();
  const tokenWorkspaceId = useAppSelector((state) => state.session.workspaceId);
  const { currentData: me, error, isFetching, refetch } = useGetMeQuery();
  const [switchWorkspace, switching] = useSwitchWorkspaceMutation();

  const wantedId = me?.workspaces.find((workspace) => workspace.slug === orgSlug)?.id;
  const mustSwitch = wantedId !== undefined && wantedId !== tokenWorkspaceId;

  useEffect(() => {
    if (mustSwitch) void switchWorkspace(wantedId);
  }, [mustSwitch, wantedId, switchWorkspace]);

  if (!me) {
    return (
      <FullPage>
        {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />}
      </FullPage>
    );
  }
  // The list may be older than a workspace that was joined a moment ago.
  if (!wantedId && isFetching) {
    return (
      <FullPage>
        <Splash />
      </FullPage>
    );
  }
  if (!wantedId) {
    return (
      <MessagePage
        title="You cannot open this workspace"
        description="It does not exist, or you are not a member of it any more."
        action={<TextLink to="/workspaces">See your workspaces</TextLink>}
      />
    );
  }
  if (mustSwitch && switching.error) {
    return (
      <FullPage>
        <ErrorState error={switching.error} onRetry={() => void switchWorkspace(wantedId)} />
      </FullPage>
    );
  }
  if (mustSwitch || me.activeWorkspaceId !== wantedId) {
    return (
      <FullPage>
        <Splash />
      </FullPage>
    );
  }
  return (
    <WorkspaceProvider me={me} id={wantedId}>
      {children}
    </WorkspaceProvider>
  );
}

function WorkspaceProvider({
  me,
  id,
  children,
}: {
  me: CurrentUser;
  id: string;
  children: ReactNode;
}) {
  const workspace = me.workspaces.find((item) => item.id === id);
  const open = useMemo<OpenWorkspace | null>(
    () =>
      workspace
        ? {
            workspace,
            workspaces: me.workspaces,
            user: me.user,
            can: (permission) => me.permissions.includes(permission),
            to: (path) => `/app/${workspace.slug}/${path}`,
          }
        : null,
    [me, workspace],
  );
  if (!open) return null;
  if (open.workspace.status === 'pending_deletion') {
    return <ClosedWorkspace workspace={open.workspace} />;
  }
  return <WorkspaceContext value={open}>{children}</WorkspaceContext>;
}

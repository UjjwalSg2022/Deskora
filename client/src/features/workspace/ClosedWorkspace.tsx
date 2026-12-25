import type { WorkspaceSummary } from '@deskora/shared';
import { TextLink } from '../../components/shared/TextLink';
import { Button } from '../../components/ui/Button';
import { useToast } from '../../hooks/use-toast';
import { AuthLayout } from '../../layouts/AuthLayout';
import { formatDate } from '../../utils/format';
import { useGetWorkspaceQuery, useRestoreWorkspaceMutation } from './workspace-api';

/** Only the owner can still open a workspace that is waiting to be deleted. */
export function ClosedWorkspace({ workspace }: { workspace: WorkspaceSummary }) {
  const { data } = useGetWorkspaceQuery(workspace.id);
  const [restore, { isLoading }] = useRestoreWorkspaceMutation();
  const toast = useToast();
  const until = data?.purgeAt ? ` until ${formatDate(data.purgeAt)}` : ' for 30 days';
  return (
    <AuthLayout
      title={`${workspace.name} is closed`}
      description={`You asked to delete this workspace. Nobody else can open it, and you can restore it${until}.`}
      footer={<TextLink to="/workspaces">See your workspaces</TextLink>}
    >
      <Button
        busy={isLoading}
        onClick={() => void restore(workspace.id).unwrap().catch(toast.error)}
      >
        Restore workspace
      </Button>
    </AuthLayout>
  );
}

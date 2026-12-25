import { LockKeyhole } from 'lucide-react';
import { Navigate } from 'react-router';
import { EmptyState } from '../../components/shared/states';
import { TextLink } from '../../components/shared/TextLink';
import { settingsPages } from './settings-pages';
import { useWorkspace } from './workspace-context';

export function NoPermission() {
  const { to } = useWorkspace();
  return (
    <EmptyState
      icon={LockKeyhole}
      title="Your role cannot open this page"
      description="Ask the owner of the workspace if you need access."
      action={<TextLink to={to('dashboard')}>Go to the dashboard</TextLink>}
    />
  );
}

/** /settings opens the first settings page that this role may use. */
export function SettingsHome() {
  const { can, to } = useWorkspace();
  const first = settingsPages(can)[0];
  return first ? <Navigate to={to(`settings/${first.path}`)} replace /> : <NoPermission />;
}

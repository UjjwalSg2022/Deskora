import { ChevronRight, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { ErrorState, Splash } from '../../components/shared/states';
import { buttonClass } from '../../components/ui/button-styles';
import { AuthLayout } from '../../layouts/AuthLayout';
import { ROLE_LABELS } from '../../utils/labels';
import { useGetMeQuery } from '../auth/auth-api';
import { LogoutButton } from '../auth/LogoutButton';

export function WorkspacesPage() {
  const { currentData: me, error, refetch } = useGetMeQuery();
  return (
    <AuthLayout
      title="Your workspaces"
      description={me && `Signed in as ${me.user.email}`}
      footer={<LogoutButton />}
    >
      {error && !me && <ErrorState error={error} onRetry={() => void refetch()} />}
      {!me && !error && <Splash />}
      {me && (
        <>
          {me.workspaces.length === 0 && (
            <p className="text-ink-muted mb-4 leading-5">
              You are not in a workspace yet. Create one, or open the link in an invitation email.
            </p>
          )}
          <ul className="divide-line mb-5 divide-y">
            {me.workspaces.map(({ id, name, slug, role, status }) => (
              <li key={id}>
                <Link
                  to={`/app/${slug}`}
                  className="hover:bg-canvas rounded-control -mx-2 flex items-center justify-between gap-3 px-2 py-3"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{name}</span>
                    <span className="text-ink-muted">
                      {status === 'pending_deletion' ? 'Waiting to be deleted' : ROLE_LABELS[role]}
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="text-ink-muted size-4 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/workspaces/new" className={buttonClass({ variant: 'secondary' })}>
            <Plus aria-hidden className="size-4" />
            Create a workspace
          </Link>
        </>
      )}
    </AuthLayout>
  );
}

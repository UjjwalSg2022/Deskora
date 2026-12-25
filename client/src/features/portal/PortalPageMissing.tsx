import { SearchX } from 'lucide-react';
import { EmptyState } from '../../components/shared/states';
import { TextLink } from '../../components/shared/TextLink';
import { useTitle } from '../../hooks/use-title';
import { usePortal } from './portal-context';

export function PortalPageMissing() {
  const { to } = usePortal();
  useTitle('Page not found');
  return (
    <EmptyState
      icon={SearchX}
      title="Page not found"
      description="The address may be mistyped, or the page may have moved."
      action={<TextLink to={to()}>Go to the help center</TextLink>}
    />
  );
}

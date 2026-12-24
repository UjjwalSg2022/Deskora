import { SearchX } from 'lucide-react';
import { EmptyState } from './states';

/** A wrong address inside a workspace. The navigation stays, so no link back is needed. */
export function PageMissing() {
  return (
    <EmptyState
      icon={SearchX}
      title="Page not found"
      description="The address may be mistyped, or the page may have moved."
    />
  );
}

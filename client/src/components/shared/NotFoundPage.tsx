import { Link } from 'react-router';
import { MessagePage } from './MessagePage';

export function NotFoundPage() {
  return (
    <MessagePage
      title="Page not found"
      description="The address may be mistyped, or the page may have moved."
      action={
        <Link to="/" className="text-accent font-medium underline underline-offset-4">
          Go to the start page
        </Link>
      }
    />
  );
}

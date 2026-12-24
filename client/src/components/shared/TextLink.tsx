import { Link, type LinkProps } from 'react-router';

export function TextLink(props: LinkProps) {
  return (
    <Link
      {...props}
      className="text-accent hover:text-accent-hover font-medium underline underline-offset-4"
    />
  );
}

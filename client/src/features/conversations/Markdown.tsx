import type { ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const TitleLine = ({ children }: { children?: ReactNode }) => (
  <p className="font-semibold whitespace-pre-wrap">{children}</p>
);

/** The link opens in a new tab, which learns nothing about this one. */
const OutsideLink = ({ href, children }: { href?: string; children?: ReactNode }) => (
  <a
    href={href}
    target="_blank"
    rel="noopener noreferrer nofollow"
    className="text-accent break-all underline"
  >
    {children}
  </a>
);

const components: Components = {
  // Headings in a message would mix with the headings of the page.
  h1: TitleLine,
  h2: TitleLine,
  h3: TitleLine,
  h4: TitleLine,
  h5: TitleLine,
  h6: TitleLine,
  p: ({ children }) => <p className="whitespace-pre-wrap">{children}</p>,
  a: ({ href, children }) => <OutsideLink href={href}>{children}</OutsideLink>,
  // Loading a picture would tell its owner who reads this, when, and from where.
  img: ({ src, alt }) => (
    <OutsideLink href={typeof src === 'string' ? src : undefined}>{alt || 'Picture'}</OutsideLink>
  ),
  ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} className="list-decimal space-y-1 pl-5">
      {children}
    </ol>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-line-strong text-ink-muted border-l-2 pl-3">
      {children}
    </blockquote>
  ),
  pre: ({ children }) => (
    <pre className="bg-neutral-soft rounded-control p-3 text-xs leading-5 break-words whitespace-pre-wrap">
      {children}
    </pre>
  ),
  code: ({ children }) => <code className="font-mono text-[0.92em]">{children}</code>,
  table: ({ children }) => (
    <table className="block max-w-full overflow-x-auto [&_:is(td,th)]:border [&_:is(td,th)]:px-2 [&_:is(td,th)]:py-1 [&_:is(td,th)]:text-left">
      {children}
    </table>
  ),
  hr: () => <hr className="border-line" />,
};

/**
 * Text that anybody may have written. HTML in it is shown as text and never becomes part
 * of the page, and links with a protocol such as `javascript:` lose their address.
 */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="space-y-2.5 leading-6 [overflow-wrap:anywhere]">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}

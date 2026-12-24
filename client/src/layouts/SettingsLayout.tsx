import { NavLink, Outlet, useLocation, useMatch } from 'react-router';
import { NoPermission } from '../features/workspace/SettingsHome';
import { settingsPages } from '../features/workspace/settings-pages';
import { useWorkspace } from '../features/workspace/workspace-context';

export function SettingsLayout() {
  const { pathname } = useLocation();
  const { can, to } = useWorkspace();
  const pages = settingsPages(can);
  const isIndex = useMatch('/app/:orgSlug/settings');
  // A page that is not in this person's list is refused here, once for all of them.
  const allowed = isIndex ?? pages.some(({ path }) => pathname === to(`settings/${path}`));
  if (!allowed || pages.length === 0) return <NoPermission />;
  return (
    <>
      <nav
        aria-label="Settings"
        className="border-line bg-surface sticky top-13 z-20 flex gap-1 overflow-x-auto border-b px-3 sm:px-5 lg:top-0"
      >
        {pages.map(({ path, label }) => (
          <NavLink
            key={path}
            to={to(`settings/${path}`)}
            className={({ isActive }) =>
              'flex h-11 items-center border-b-2 px-2 font-medium whitespace-nowrap focus-visible:-outline-offset-2 ' +
              (isActive
                ? 'border-accent text-ink'
                : 'text-ink-muted hover:text-ink border-transparent')
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}

import {
  Bell,
  BookOpen,
  ChartColumn,
  ChevronsUpDown,
  CircleUser,
  Contact,
  Keyboard,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  Plus,
  Settings,
  Ticket,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { Alert } from '../components/ui/Alert';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { buttonClass } from '../components/ui/button-styles';
import { Dialog } from '../components/ui/Dialog';
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '../components/ui/Menu';
import { useLogoutMutation } from '../features/auth/auth-api';
import { useReportPages } from '../features/reports/reports-pages';
import { settingsPages } from '../features/workspace/settings-pages';
import { useCountUnreadQuery } from '../features/notifications/notification-api';
import { useLive, usePolling } from '../features/live/live-context';
import { LiveProvider } from '../features/live/LiveProvider';
import { useWorkspace } from '../features/workspace/workspace-context';
import { WorkspaceGate } from '../features/workspace/WorkspaceGate';
import { useGetTicketCountsQuery } from '../features/tickets/ticket-api';
import { useShortcuts } from '../hooks/use-shortcuts';
import { useToast } from '../hooks/use-toast';
import { ROLE_LABELS } from '../utils/labels';
import { ShortcutsDialog } from './ShortcutsDialog';

export function StaffLayout() {
  return (
    <WorkspaceGate>
      <LiveProvider>
        <Shell />
      </LiveProvider>
    </WorkspaceGate>
  );
}

function Shell() {
  const { workspace, can, to } = useWorkspace();
  const { status } = useLive();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const showHelp = () => {
    setMenuOpen(false);
    setHelpOpen(true);
  };
  useShortcuts({
    c: can('tickets.create') ? () => void navigate(to('tickets/new')) : undefined,
    '?': showHelp,
  });
  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <a
        href="#content"
        className="bg-surface shadow-overlay rounded-control sr-only z-60 px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>

      <header className="border-line bg-surface sticky top-0 z-30 flex h-13 items-center gap-2 border-b px-3 lg:hidden">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Open navigation"
          onClick={() => setMenuOpen(true)}
        >
          <MenuIcon aria-hidden className="size-5" />
        </Button>
        <span className="min-w-0 flex-1 truncate font-semibold">{workspace.name}</span>
        <BellLink />
      </header>
      <Dialog look="menu" title="Navigation" open={menuOpen} onClose={() => setMenuOpen(false)}>
        <Navigation onNavigate={() => setMenuOpen(false)} onHelp={showHelp} />
      </Dialog>
      <ShortcutsDialog open={helpOpen} onClose={() => setHelpOpen(false)} />

      <aside className="border-line bg-surface sticky top-0 hidden h-dvh w-58 shrink-0 border-r p-3 lg:flex">
        <Navigation onHelp={showHelp} />
      </aside>

      <main id="content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">
        {workspace.status === 'suspended' && (
          <div className="px-4 pt-4 sm:px-6">
            <Alert tone="warning">
              This workspace is suspended. You can read everything, but you cannot change anything.
            </Alert>
          </div>
        )}
        {status === 'paused' && (
          <div className="px-4 pt-4 sm:px-6">
            <Alert tone="info">
              Live updates are paused. Deskora is trying to connect again, and checks for news every
              30 seconds until then.
            </Alert>
          </div>
        )}
        <Outlet />
      </main>
    </div>
  );
}

/** For small screens, where the navigation is hidden. */
function BellLink() {
  const { to } = useWorkspace();
  const { data: unread = 0 } = useCountUnreadQuery(undefined, usePolling());
  return (
    <Link
      to={to('notifications')}
      aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
      className={`${buttonClass({ variant: 'ghost', size: 'icon' })} relative`}
    >
      <Bell aria-hidden className="size-5" />
      {unread > 0 && (
        <span aria-hidden className="bg-accent absolute top-1 right-1 size-2 rounded-full" />
      )}
    </Link>
  );
}

interface NavItemProps {
  to: string;
  icon: LucideIcon;
  label: string;
  count?: number;
  /** What the number means, for screen readers. */
  countNote?: string;
  onNavigate?: () => void;
}

function NavItem({ to, icon: Icon, label, count, countNote, onNavigate }: NavItemProps) {
  return (
    <NavLink
      to={to}
      onClick={onNavigate}
      className={({ isActive }) =>
        'rounded-control flex h-9 items-center gap-2.5 px-2.5 font-medium transition-colors duration-150 ' +
        (isActive
          ? 'bg-accent-soft text-accent'
          : 'text-ink-muted hover:bg-neutral-soft hover:text-ink')
      }
    >
      <Icon aria-hidden className="size-4" />
      <span className="flex-1">{label}</span>
      {count !== undefined && count > 0 && (
        <span className="text-xs tabular-nums">
          {count}
          <span className="sr-only"> {countNote}</span>
        </span>
      )}
    </NavLink>
  );
}

interface NavigationProps {
  onNavigate?: () => void;
  onHelp: () => void;
}

function Navigation({ onNavigate, onHelp }: NavigationProps) {
  const { can, to } = useWorkspace();
  const polling = usePolling();
  const { data: counts } = useGetTicketCountsQuery(undefined, polling);
  const { data: unread } = useCountUnreadQuery(undefined, polling);
  const reports = useReportPages();
  const firstSettingsPage = settingsPages(can)[0];
  return (
    <nav aria-label="Main" className="flex w-full flex-col gap-1">
      <WorkspaceSwitcher />
      {can('tickets.create') && (
        <Link
          to={to('tickets/new')}
          onClick={onNavigate}
          className={`${buttonClass()} my-2 w-full`}
        >
          <Plus aria-hidden className="size-4" />
          New ticket
        </Link>
      )}
      <NavItem
        to={to('dashboard')}
        icon={LayoutDashboard}
        label="Dashboard"
        onNavigate={onNavigate}
      />
      <NavItem
        to={to('tickets')}
        icon={Ticket}
        label="Tickets"
        count={counts?.mine}
        countNote="assigned to you"
        onNavigate={onNavigate}
      />
      <NavItem
        to={to('notifications')}
        icon={Bell}
        label="Notifications"
        count={unread}
        countNote="unread"
        onNavigate={onNavigate}
      />
      <NavItem to={to('customers')} icon={Contact} label="Customers" onNavigate={onNavigate} />
      {can('articles.read') && (
        <NavItem to={to('articles')} icon={BookOpen} label="Articles" onNavigate={onNavigate} />
      )}
      {reports && reports.length > 0 && (
        <NavItem to={to('reports')} icon={ChartColumn} label="Reports" onNavigate={onNavigate} />
      )}
      {firstSettingsPage && (
        <NavItem to={to('settings')} icon={Settings} label="Settings" onNavigate={onNavigate} />
      )}
      <div className="mt-auto pt-4">
        <UserMenu onNavigate={onNavigate} onHelp={onHelp} />
      </div>
    </nav>
  );
}

function WorkspaceSwitcher() {
  const { workspace, workspaces } = useWorkspace();
  const navigate = useNavigate();
  const others = workspaces.filter(({ id }) => id !== workspace.id);
  return (
    <Menu
      trigger={
        <button
          type="button"
          className="hover:bg-neutral-soft rounded-control flex h-11 w-full cursor-pointer items-center gap-2.5 px-2 text-left"
        >
          <span
            aria-hidden
            className="bg-ink rounded-control grid size-7 shrink-0 place-items-center text-xs font-semibold text-white uppercase"
          >
            {[...workspace.name][0]}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate leading-4 font-semibold">{workspace.name}</span>
            <span className="text-ink-muted block text-xs">{ROLE_LABELS[workspace.role]}</span>
          </span>
          <span className="sr-only">Switch workspace</span>
          <ChevronsUpDown aria-hidden className="text-ink-muted size-4 shrink-0" />
        </button>
      }
    >
      {others.length > 0 && <MenuLabel>Switch to</MenuLabel>}
      {others.map(({ id, name, slug }) => (
        <MenuItem key={id} onSelect={() => void navigate(`/app/${slug}`)}>
          <span className="max-w-56 truncate">{name}</span>
        </MenuItem>
      ))}
      {others.length > 0 && <MenuSeparator />}
      <MenuItem onSelect={() => void navigate('/workspaces/new')}>
        <Plus aria-hidden className="size-4" />
        Create a workspace
      </MenuItem>
    </Menu>
  );
}

function UserMenu({ onNavigate, onHelp }: NavigationProps) {
  const { user, to } = useWorkspace();
  const navigate = useNavigate();
  const [logout] = useLogoutMutation();
  const toast = useToast();
  return (
    <Menu
      trigger={
        <button
          type="button"
          className="hover:bg-neutral-soft rounded-control flex h-10 w-full cursor-pointer items-center gap-2.5 px-2 text-left"
        >
          <Avatar name={user.name} />
          <span className="min-w-0 flex-1 truncate font-medium">{user.name}</span>
        </button>
      }
    >
      <MenuLabel>{user.email}</MenuLabel>
      <MenuItem
        onSelect={() => {
          onNavigate?.();
          void navigate(to('account'));
        }}
      >
        <CircleUser aria-hidden className="size-4" />
        My account
      </MenuItem>
      <MenuItem onSelect={onHelp}>
        <Keyboard aria-hidden className="size-4" />
        Keyboard shortcuts
      </MenuItem>
      <MenuItem onSelect={() => void logout().unwrap().catch(toast.error)}>
        <LogOut aria-hidden className="size-4" />
        Log out
      </MenuItem>
    </Menu>
  );
}

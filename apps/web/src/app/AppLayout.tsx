import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { Avatar } from '../components/ui/Avatar';
import { Dropdown, type DropdownItem } from '../components/ui/Dropdown';
import { LanguageSwitcher } from '../components/ui/LanguageSwitcher';
import { LogoMark } from '../components/ui/icons';
import { useAuth, useCurrentUser } from '../features/auth/AuthProvider';
import { useT } from '../i18n/I18nProvider';
import { useWorkspaceRealtime } from '../features/realtime/use-workspace-realtime';
import { HeaderActionsSlot, HeaderStatusSlot } from './header-slots';

function UserMenu() {
  const t = useT();
  const user = useCurrentUser();
  const { logout } = useAuth();
  const items: DropdownItem[] = [
    { key: 'invitations', label: t('layout.myInvitations'), to: '/invitations' },
    {
      key: 'logout',
      label: t('layout.logout'),
      onSelect: () => void logout(),
      separatorBefore: true,
    },
  ];
  return (
    <Dropdown
      label={t('layout.userMenu')}
      items={items}
      header={
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-900">{user.name}</p>
          <p className="truncate text-xs text-slate-600">{user.email}</p>
        </div>
      }
      trigger={
        <>
          <Avatar name={user.name} src={user.avatarUrl} size="sm" />
          <span className="hidden max-w-32 truncate text-sm font-medium sm:inline">
            {user.name}
          </span>
        </>
      }
    />
  );
}

/** Shell of every signed-in page: header (logo, status slot, actions slot, language, user menu). */
export function AppLayout() {
  // Workspace-level socket events (access revoked, membership changed) on every page.
  useWorkspaceRealtime();
  const t = useT();
  const { pathname } = useLocation();
  // Opening a card keeps the board page: only real page changes move focus.
  const page = pathname.replace(/\/c\/[^/]+$/, '');
  const mainRef = useRef<HTMLElement>(null);
  const previousPage = useRef(page);
  useEffect(() => {
    if (previousPage.current !== page) {
      previousPage.current = page;
      mainRef.current?.focus({ preventScroll: true }); // keyboard / screen reader start at the new page
    }
  }, [page]);
  return (
    <div className="flex min-h-full flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        {t('layout.skipToContent')}
      </a>
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:px-6">
        <Link
          to="/w"
          aria-label={t('layout.homeLink')}
          className="flex items-center gap-2 rounded-md text-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          <LogoMark />
          <span className="hidden text-lg font-semibold sm:inline">{t('common.appName')}</span>
        </Link>
        <div className="flex items-center gap-2 sm:gap-3">
          <HeaderStatusSlot />
          <HeaderActionsSlot />
          <LanguageSwitcher />
          <UserMenu />
        </div>
      </header>
      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        className="flex min-h-0 flex-1 flex-col outline-none"
      >
        <Outlet />
      </main>
    </div>
  );
}

import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router';
import { Avatar } from '../components/ui/Avatar';
import { Dropdown, type DropdownItem } from '../components/ui/Dropdown';
import { LanguageSwitcher } from '../components/ui/LanguageSwitcher';
import { LogoLink } from '../components/ui/LogoLink';
import { ThemeSwitcher } from '../components/ui/ThemeSwitcher';
import { useAuth, useCurrentUser } from '../features/auth/AuthProvider';
import { useT } from '../i18n/I18nProvider';
import { useWorkspaceRealtime } from '../features/realtime/use-workspace-realtime';
import { HeaderActionsSlot, HeaderStatusSlot } from './header-slots';

function UserMenu() {
  const t = useT();
  const user = useCurrentUser();
  const { logout } = useAuth();
  const items: DropdownItem[] = [
    { key: 'account', label: t('layout.account'), to: '/account' },
    { key: 'invitations', label: t('layout.myInvitations'), to: '/invitations' },
    {
      key: 'logout',
      label: t('layout.logout'),
      onSelect: () => void logout(),
    },
  ];
  return (
    <Dropdown
      label={t('layout.userMenu')}
      labelInTrigger
      items={items}
      header={
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-ink">{user.name}</p>
          <p className="truncate text-sm text-muted">{user.email}</p>
        </div>
      }
      footer={
        <>
          <p className="text-sm font-semibold text-ink">{t('common.theme')}</p>
          <ThemeSwitcher />
          <p className="mt-2 text-sm font-semibold text-ink">{t('common.language')}</p>
          <LanguageSwitcher />
        </>
      }
      trigger={
        <>
          <Avatar name={user.name} src={user.avatarUrl} size="sm" />
          <span className="max-w-32 truncate text-[15px] font-medium max-sm:sr-only">
            {user.name}
          </span>
          <span className="sr-only">{t('layout.userMenu')}</span>
        </>
      }
    />
  );
}

/** Shell of every signed-in page: header (logo, status slot, actions slot, user menu with theme and language). */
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
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-[10px] focus:bg-raised focus:px-4 focus:py-2 focus:font-semibold focus:shadow-float"
      >
        {t('layout.skipToContent')}
      </a>
      <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-4 sm:px-8">
        <LogoLink to="/w" compact />
        <div className="flex items-center gap-2 sm:gap-4">
          <HeaderStatusSlot />
          <HeaderActionsSlot />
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

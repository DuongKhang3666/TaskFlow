import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { LanguageSwitcher } from '../../components/ui/LanguageSwitcher';
import { LogoMark } from '../../components/ui/icons';
import { useT } from '../../i18n/I18nProvider';

/** Centered card shared by the login, register and OAuth callback pages. */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const t = useT();
  return (
    <div className="flex min-h-full flex-col bg-slate-50">
      <header className="flex items-center justify-between px-4 py-4 sm:px-8">
        <Link
          to="/"
          aria-label={t('layout.homeLink')}
          className="flex items-center gap-2 rounded-md text-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          <LogoMark />
          <span className="text-lg font-semibold">{t('common.appName')}</span>
        </Link>
        <LanguageSwitcher />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-12 pt-4 sm:items-center sm:pt-0">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
          {subtitle ? <p className="mt-1 text-sm text-slate-600">{subtitle}</p> : null}
          <div className="mt-6 flex flex-col gap-4">{children}</div>
          {footer ? <div className="mt-6 text-center text-sm text-slate-600">{footer}</div> : null}
        </div>
      </main>
    </div>
  );
}

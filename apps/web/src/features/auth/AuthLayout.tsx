import type { ReactNode } from 'react';
import { LanguageSwitcher } from '../../components/ui/LanguageSwitcher';
import { LogoLink } from '../../components/ui/LogoLink';
import { ThemeMenu } from '../../components/ui/ThemeSwitcher';
import { useDocumentTitle } from '../../lib/use-document-title';
import { AuthBoardIllustration } from './AuthBoardIllustration';

/** Login, register and OAuth callback: the form on the left, a board running off the right edge. */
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
  useDocumentTitle(title);
  return (
    <div className="min-h-full lg:grid lg:grid-cols-[minmax(30rem,45%)_minmax(0,1fr)]">
      <div className="mx-auto flex min-h-full w-full max-w-[460px] flex-col px-5">
        <header className="flex items-center justify-between gap-3 pt-5 lg:pt-[30px]">
          <LogoLink to="/" />
          <div className="flex items-center gap-3">
            <div className="hidden sm:block">
              <LanguageSwitcher className="gap-x-4" />
            </div>
            <ThemeMenu />
          </div>
        </header>
        <main className="flex flex-1 flex-col pt-12 pb-16 lg:justify-center lg:pt-8">
          <h1 className="text-[32px] leading-tight font-bold tracking-[-0.015em] text-ink sm:text-[40px]">
            {title}
          </h1>
          {subtitle ? <p className="mt-1.5 text-base text-muted">{subtitle}</p> : null}
          <div className="mt-6 flex flex-col gap-6">{children}</div>
          {footer ? <div className="mt-8 text-[15px] text-muted">{footer}</div> : null}
          <div className="mt-6 sm:hidden">
            <LanguageSwitcher />
          </div>
        </main>
      </div>
      <div className="sticky top-0 hidden h-dvh overflow-hidden lg:block">
        <AuthBoardIllustration />
      </div>
    </div>
  );
}

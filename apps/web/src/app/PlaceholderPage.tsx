import { Link } from 'react-router';
import { LanguageSwitcher } from '../components/ui/LanguageSwitcher';
import { useT } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/messages';

/** Temporary page shown until the owning agent replaces the route (Phase 0 scaffold). */
export function PlaceholderPage({ titleKey }: { titleKey: MessageKey }) {
  const t = useT();
  return (
    <main className="mx-auto flex min-h-full max-w-2xl flex-col gap-6 px-6 py-16">
      <header className="flex items-center justify-between">
        <Link to="/" className="text-xl font-semibold text-blue-700">
          {t('common.appName')}
        </Link>
        <LanguageSwitcher />
      </header>
      <section className="rounded-lg border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-semibold">{t(titleKey)}</h1>
        <p className="mt-2 text-slate-600">{t('placeholder.comingSoon')}</p>
      </section>
    </main>
  );
}

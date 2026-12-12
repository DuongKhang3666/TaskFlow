import { useT } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/messages';

/** Temporary page shown until the owning agent replaces the route (Phase 0 scaffold). */
export function PlaceholderPage({ titleKey }: { titleKey: MessageKey }) {
  const t = useT();
  return (
    <section className="mx-auto w-full max-w-2xl px-6 py-12">
      <div className="rounded-lg border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-semibold">{t(titleKey)}</h1>
        <p className="mt-2 text-slate-600">{t('placeholder.comingSoon')}</p>
      </div>
    </section>
  );
}

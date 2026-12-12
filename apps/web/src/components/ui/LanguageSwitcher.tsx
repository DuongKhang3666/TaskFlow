import { LOCALES } from '@taskflow/shared';
import { useI18n } from '../../i18n/I18nProvider';

/** vi/en toggle (US-I18N-01). Switching keeps all React state: only the dictionary changes. */
export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div
      role="group"
      aria-label={t('common.language')}
      className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-sm"
    >
      {LOCALES.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => setLocale(option)}
          aria-pressed={locale === option}
          className={`rounded px-2 py-1 ${locale === option ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
        >
          {t(`common.languages.${option}`)}
        </button>
      ))}
    </div>
  );
}

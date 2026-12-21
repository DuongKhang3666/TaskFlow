import { LOCALES } from '@taskflow/shared';
import { useI18n } from '../../i18n/I18nProvider';

/** vi/en toggle (US-I18N-01). Switching keeps all React state: only the dictionary changes. */
export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div
      role="group"
      aria-label={t('common.language')}
      className="inline-flex rounded-md border border-line-strong bg-raised p-0.5 text-sm"
    >
      {LOCALES.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => setLocale(option)}
          aria-pressed={locale === option}
          className={`rounded px-2 py-1 ${locale === option ? 'bg-brand text-white' : 'text-ink hover:bg-sunken'}`}
        >
          {t(`common.languages.${option}`)}
        </button>
      ))}
    </div>
  );
}

import { LOCALES } from '@taskflow/shared';
import { useI18n } from '../../i18n/I18nProvider';
import { OptionRow } from './OptionRow';

/** vi/en choice (US-I18N-01). Switching keeps all React state: only the dictionary changes. */
export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <OptionRow
      label={t('common.language')}
      options={LOCALES}
      value={locale}
      onChange={setLocale}
      labelFor={(option) => t(`common.languages.${option}`)}
      className={className}
    />
  );
}

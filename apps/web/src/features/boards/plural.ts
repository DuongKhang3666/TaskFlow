import { useCallback, useMemo } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/messages';

/**
 * Picks the `...One` / `...Other` key for a count with `Intl.PluralRules` of the current locale
 * (Vietnamese has a single form, English has two). Local until the shared plural helper is merged.
 */
export function usePluralKey() {
  const { locale } = useI18n();
  const rules = useMemo(() => new Intl.PluralRules(locale), [locale]);
  return useCallback(
    (count: number, keys: { one: MessageKey; other: MessageKey }): MessageKey =>
      rules.select(count) === 'one' ? keys.one : keys.other,
    [rules],
  );
}

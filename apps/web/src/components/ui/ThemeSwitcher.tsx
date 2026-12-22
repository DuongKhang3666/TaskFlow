import { useT } from '../../i18n/I18nProvider';
import { THEMES, useTheme } from '../../lib/theme';
import { Dropdown } from './Dropdown';
import { MoonIcon, SunIcon } from './icons';
import { OptionRow } from './OptionRow';

/** Light / dark / system choice (US-UI-02), written out. */
export function ThemeSwitcher() {
  const t = useT();
  const { theme, setTheme } = useTheme();
  return (
    <OptionRow
      label={t('common.theme')}
      options={THEMES}
      value={theme}
      onChange={setTheme}
      labelFor={(option) => t(`common.themes.${option}`)}
    />
  );
}

/** The same choice behind one icon, for tight spots such as the sign-in page. */
export function ThemeMenu() {
  const t = useT();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const Icon = resolvedTheme === 'dark' ? MoonIcon : SunIcon;
  return (
    <Dropdown
      label={t('common.theme')}
      showChevron={false}
      trigger={
        <span className="inline-flex size-8 items-center justify-center">
          <Icon width={20} height={20} />
        </span>
      }
      items={THEMES.map((option) => ({
        key: option,
        label: t(`common.themes.${option}`),
        checked: option === theme,
        onSelect: () => setTheme(option),
      }))}
    />
  );
}

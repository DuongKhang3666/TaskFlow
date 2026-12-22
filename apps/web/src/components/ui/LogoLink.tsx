import { Link } from 'react-router';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { LogoMark } from './icons';

/** Logo + product name, linking home. `compact` keeps only the mark on phones. */
export function LogoLink({ to, compact = false }: { to: string; compact?: boolean }) {
  const t = useT();
  return (
    <Link
      to={to}
      aria-label={t('layout.homeLink')}
      className="flex h-10 items-center gap-3 rounded-md text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
    >
      <LogoMark width={compact ? 26 : 30} height={compact ? 26 : 30} />
      <span
        className={cn(
          'font-bold tracking-[-0.01em]',
          compact ? 'hidden text-xl sm:inline' : 'text-[22px]',
        )}
      >
        {t('common.appName')}
      </span>
    </Link>
  );
}

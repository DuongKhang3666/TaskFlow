import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';

const SIZES = { sm: 'size-4 border-2', md: 'size-6 border-2', lg: 'size-10 border-[3px]' } as const;

/** Loading indicator announced to screen readers through its visually hidden label. */
export function Spinner({
  size = 'md',
  tone = 'brand',
  className,
  label,
}: {
  size?: keyof typeof SIZES;
  /** `current` inherits the surrounding text color (e.g. inside a button). */
  tone?: 'brand' | 'current';
  className?: string;
  /** Already translated; defaults to "Loading…". */
  label?: string;
}) {
  const t = useT();
  return (
    <span
      role="status"
      className={cn('inline-flex items-center', tone === 'brand' && 'text-brand-ink', className)}
    >
      <span
        aria-hidden="true"
        className={cn('animate-spin rounded-full border-current border-t-transparent', SIZES[size])}
      />
      <span className="sr-only">{label ?? t('common.loading')}</span>
    </span>
  );
}

/** Centered spinner that fills its container (route-level loading). */
export function FullPageSpinner() {
  return (
    <div className="flex min-h-[60vh] w-full items-center justify-center">
      <Spinner size="lg" />
    </div>
  );
}

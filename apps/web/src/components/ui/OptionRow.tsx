import { cn } from '../../lib/cn';

/** Small single choice shown as words; the current one is bold and underlined. */
export function OptionRow<T extends string>({
  label,
  options,
  value,
  onChange,
  labelFor,
  className,
}: {
  /** Accessible name of the group (already translated). */
  label: string;
  options: readonly T[];
  value: T;
  onChange: (option: T) => void;
  labelFor: (option: T) => string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn('flex flex-wrap gap-x-5', className)}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          aria-pressed={option === value}
          className="group inline-flex h-10 items-center rounded-md text-[15px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <span
            className={cn(
              'border-b-2 pb-0.5',
              option === value
                ? 'border-ink font-semibold text-ink'
                : 'border-transparent text-muted group-hover:text-ink',
            )}
          >
            {labelFor(option)}
          </span>
        </button>
      ))}
    </div>
  );
}

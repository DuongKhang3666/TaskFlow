import type { LabelDto } from '@taskflow/shared';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { LABEL_COLOR_CLASSES } from '../boards/colors';

/**
 * A label as a coloured chip. A colour-only label (empty name, allowed by spec 7.2) shows a bar
 * and gives its colour name to assistive tech.
 */
export function LabelChip({
  label,
  size = 'sm',
  className,
}: {
  label: Pick<LabelDto, 'name' | 'color'>;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const t = useT();
  const colorName = t(`label.colors.${label.color}`);
  return (
    <span
      title={label.name === '' ? colorName : label.name}
      className={cn(
        'inline-flex max-w-full items-center truncate rounded font-medium',
        size === 'sm'
          ? 'min-h-2 min-w-10 px-1.5 text-[11px] leading-4'
          : 'min-h-7 min-w-12 px-2 text-xs',
        LABEL_COLOR_CLASSES[label.color],
        className,
      )}
    >
      {label.name === '' ? <span className="sr-only">{colorName}</span> : label.name}
    </span>
  );
}

import type { LabelDto } from '@taskflow/shared';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';

/**
 * A label: a dot in its colour and its name. A colour-only label (empty name, allowed by spec
 * 7.2) is just the dot on a card; the colour name is there for assistive tech, or for everyone
 * where labels are chosen (`showColorName`).
 */
export function LabelTag({
  label,
  showColorName = false,
  className,
}: {
  label: Pick<LabelDto, 'name' | 'color'>;
  showColorName?: boolean;
  className?: string;
}) {
  const t = useT();
  const colorName = t(`label.colors.${label.color}`);
  const name = label.name === '' && showColorName ? colorName : label.name;
  return (
    <span
      data-tone={label.color}
      title={label.name === '' ? colorName : undefined}
      className={cn('inline-flex max-w-full min-w-0 items-center gap-1.5', className)}
    >
      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-tone" />
      {name === '' ? (
        <span className="sr-only">{colorName}</span>
      ) : (
        <span className="min-w-0 truncate">{name}</span>
      )}
    </span>
  );
}

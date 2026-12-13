import {
  createLabelSchema,
  LABEL_COLORS,
  type LabelColor,
  type LabelDto,
  LIMITS,
} from '@taskflow/shared';
import { useForm, useWatch } from 'react-hook-form';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { zodFormResolver } from '../../lib/form';
import { LABEL_COLOR_CLASSES } from '../boards/colors';
import { LabelChip } from './LabelChip';

interface LabelValues {
  name: string;
  color: LabelColor;
}

/**
 * Create / edit form of a board label (US-CARD-04 AC1): name 0–30 characters, colour from the
 * `LabelColor` palette (native radios: arrow keys move between colours). Validated with
 * `createLabelSchema` from `@taskflow/shared`.
 */
export function LabelEditor({
  label,
  busy = false,
  onSubmit,
  onCancel,
  onDelete,
}: {
  /** The label being edited; `undefined` = create. */
  label?: LabelDto;
  busy?: boolean;
  onSubmit: (values: { name: string; color: LabelColor }) => void;
  onCancel: () => void;
  /** Shown only when editing and the user may delete labels. */
  onDelete?: () => void;
}) {
  const t = useT();
  const { register, handleSubmit, control, formState } = useForm<
    { name?: string; color: LabelColor },
    unknown,
    LabelValues
  >({
    resolver: zodFormResolver(createLabelSchema),
    defaultValues: { name: label?.name ?? '', color: label?.color ?? LABEL_COLORS[0] },
  });
  const name = useWatch({ control, name: 'name' }) ?? '';
  const color = useWatch({ control, name: 'color' });

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit((values) => onSubmit(values))(event)}
      className="flex flex-col gap-3"
    >
      <p className="text-sm font-semibold text-slate-900">
        {label ? t('label.editTitle') : t('label.createTitle')}
      </p>
      <div className="flex min-h-9 items-center justify-center rounded-md bg-slate-50 p-2">
        <LabelChip label={{ name: name.trim(), color }} size="md" />
      </div>
      <Input
        label={t('label.name')}
        placeholder={t('label.namePlaceholder')}
        maxLength={LIMITS.labelName}
        autoComplete="off"
        autoFocus
        error={formState.errors.name}
        className="h-9"
        {...register('name')}
      />
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium text-slate-800">{t('label.color')}</legend>
        <div className="grid grid-cols-4 gap-2">
          {LABEL_COLORS.map((option) => (
            <label key={option} className="relative cursor-pointer">
              <input type="radio" value={option} className="peer sr-only" {...register('color')} />
              <span
                aria-hidden="true"
                className={cn(
                  'block h-8 rounded-md border border-black/10 peer-checked:ring-2 peer-checked:ring-blue-600 peer-checked:ring-offset-1 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-600',
                  LABEL_COLOR_CLASSES[option],
                )}
              />
              <span className="sr-only">{t(`label.colors.${option}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" loading={busy}>
          {label ? t('common.save') : t('label.create')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
        {label && onDelete ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={onDelete}
            disabled={busy}
            className="ml-auto text-red-700 hover:bg-red-50"
          >
            {t('common.delete')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

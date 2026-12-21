import {
  createLabelSchema,
  LABEL_COLORS,
  type LabelColor,
  type LabelDto,
  LIMITS,
} from '@taskflow/shared';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Button } from '../../components/ui/Button';
import { ColorPicker } from '../../components/ui/ColorPicker';
import { Input } from '../../components/ui/Input';
import { useT } from '../../i18n/I18nProvider';
import { zodFormResolver } from '../../lib/form';
import { LabelTag } from './LabelTag';

interface LabelValues {
  name: string;
  color: LabelColor;
}

/**
 * Create / edit form of a board label (US-CARD-04 AC1): name 0–30 characters, colour from the
 * `LabelColor` palette. Validated with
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
      <p className="text-[15px] font-semibold text-ink">
        {label ? t('label.editTitle') : t('label.createTitle')}
      </p>
      <LabelTag
        label={{ name: name.trim(), color }}
        showColorName
        className="text-[15px] text-ink"
      />
      <Input
        label={t('label.name')}
        placeholder={t('label.namePlaceholder')}
        maxLength={LIMITS.labelName}
        autoComplete="off"
        autoFocus
        error={formState.errors.name}
        className="h-10"
        {...register('name')}
      />
      <Controller
        control={control}
        name="color"
        render={({ field }) => (
          <ColorPicker
            label={t('label.color')}
            colors={LABEL_COLORS}
            value={field.value}
            onChange={field.onChange}
            labelFor={(option) => t(`label.colors.${option}`)}
          />
        )}
      />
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
            className="ml-auto text-danger-ink hover:bg-danger-soft"
          >
            {t('common.delete')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

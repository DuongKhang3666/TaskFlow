import { updateCardSchema } from '@taskflow/shared';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useT } from '../../i18n/I18nProvider';
import { zodFormResolver } from '../../lib/form';
import { useNow } from '../boards/now-context';
import {
  browserTimeZone,
  defaultDueInputValue,
  fromLocalInputValue,
  toLocalInputValue,
} from './due-input';

/**
 * The `<input type="datetime-local">` value (local time) turned into the API's UTC `dueAt`, then
 * checked by the very schema the API uses (`updateCardSchema.dueAt`). An empty value reads as
 * "required" (removing goes through its own button), an unparsable one as "invalid".
 */
const dueFormSchema = z.object({
  dueAt: z
    .string()
    .min(1)
    .transform((value, ctx) => {
      const iso = fromLocalInputValue(value);
      if (iso === null) {
        ctx.addIssue({ code: 'custom', message: 'invalid local date-time' });
        return z.NEVER;
      }
      return iso;
    })
    .pipe(updateCardSchema.shape.dueAt.unwrap().unwrap()),
});

type DueFormInput = z.input<typeof dueFormSchema>;
type DueFormOutput = z.output<typeof dueFormSchema>;

/**
 * Due date picker of the card modal (US-CARD-02 AC1): the user picks a local date and time, the
 * card stores it as UTC. Removing or changing the due date lets the server reset
 * `dueReminderSentAt` (AC3). The "completed" toggle lives in the modal's summary, not here.
 */
export function DueDatePicker({
  dueAt,
  canWrite,
  onSave,
  onDone,
}: {
  dueAt: string | null;
  canWrite: boolean;
  /** `null` removes the due date. */
  onSave: (dueAt: string | null) => void;
  /** Closes the panel after a save / removal. */
  onDone: () => void;
}) {
  const t = useT();
  const now = useNow();
  const { register, handleSubmit, control, formState } = useForm<
    DueFormInput,
    unknown,
    DueFormOutput
  >({
    resolver: zodFormResolver(dueFormSchema),
    defaultValues: {
      dueAt: dueAt === null ? defaultDueInputValue(now) : toLocalInputValue(dueAt),
    },
  });
  const draft = useWatch({ control, name: 'dueAt' });
  const next = fromLocalInputValue(draft);
  const unchanged = next !== null && dueAt !== null && Date.parse(dueAt) === Date.parse(next);

  const submit = handleSubmit((values) => {
    if (dueAt !== null && Date.parse(dueAt) === Date.parse(values.dueAt)) {
      return;
    }
    onSave(values.dueAt);
    onDone();
  });

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-2">
      <Input
        type="datetime-local"
        // The side column is narrow: "12/31/2026 05:00 PM" and the calendar icon must both fit.
        className="px-2.5! text-sm!"
        label={t('card.dueDate.label')}
        hint={t('card.dueDate.timeZone', { zone: browserTimeZone() })}
        error={formState.errors.dueAt}
        disabled={!canWrite}
        required
        {...register('dueAt')}
      />
      {canWrite ? (
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={unchanged}>
            {t('common.save')}
          </Button>
          {dueAt !== null ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onSave(null);
                onDone();
              }}
            >
              {t('card.dueDate.remove')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

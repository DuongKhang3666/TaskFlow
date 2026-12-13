import { type FormEvent, useId, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { CONTROL_CLASS } from '../../components/ui/Input';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { useNow } from '../boards/now-context';
import {
  browserTimeZone,
  defaultDueInputValue,
  fromLocalInputValue,
  toLocalInputValue,
} from './due-input';

/**
 * Due date (local date + time, sent as UTC) and the "completed" toggle (US-CARD-02). Removing
 * or changing the due date lets the server reset `dueReminderSentAt` (AC3).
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
  const inputId = useId();
  const hintId = useId();
  const [value, setValue] = useState(() =>
    dueAt === null ? defaultDueInputValue(now) : toLocalInputValue(dueAt),
  );
  const next = fromLocalInputValue(value);
  const unchanged = next !== null && dueAt !== null && Date.parse(dueAt) === Date.parse(next);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (next === null || unchanged) {
      return;
    }
    onSave(next);
    onDone();
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-2">
      <label htmlFor={inputId} className="text-sm font-medium text-slate-800">
        {t('card.dueDate.label')}
      </label>
      <input
        id={inputId}
        type="datetime-local"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        disabled={!canWrite}
        required
        aria-describedby={hintId}
        className={cn(CONTROL_CLASS, 'h-9 border-slate-300')}
      />
      <p id={hintId} className="text-xs text-slate-600">
        {t('card.dueDate.timeZone', { zone: browserTimeZone() })}
      </p>
      {canWrite ? (
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={next === null || unchanged}>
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

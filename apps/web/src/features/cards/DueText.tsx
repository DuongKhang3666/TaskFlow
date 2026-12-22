import { CheckIcon, ClockIcon } from '../../components/ui/icons';
import { useFormat, useT } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/messages';
import { cn } from '../../lib/cn';
import { useNow } from '../boards/now-context';
import { dueDay, dueStatus, type DueStatus } from './due-status';

/**
 * US-CARD-02 AC1: overdue in danger ink, due within a day in strong ink, the rest quiet. The word
 * ("Late", "Today") says the same thing as the colour.
 */
const DUE_STYLES: Record<DueStatus, string> = {
  done: 'text-muted',
  overdue: 'font-semibold text-danger-ink',
  soon: 'font-semibold text-ink',
  later: 'text-muted',
};

/** The whole sentence, for assistive tech and as the tooltip. */
const DUE_LABELS: Record<DueStatus, MessageKey> = {
  done: 'card.dueDone',
  overdue: 'card.dueOverdue',
  soon: 'card.dueSoon',
  later: 'card.due',
};

const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
const DAY_WITH_YEAR: Intl.DateTimeFormatOptions = { ...DAY, year: 'numeric' };

/** Due date with its clock (browser time zone, current locale); ticks with the board clock. */
export function DueText({
  dueAt,
  completedAt,
  withTime = false,
  className,
}: {
  dueAt: string;
  completedAt: string | null;
  /** Adds the time of day (card modal). */
  withTime?: boolean;
  className?: string;
}) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const status = dueStatus(dueAt, completedAt, now);
  const day = status === 'overdue' ? null : dueDay(dueAt, now);
  const otherYear = new Date(dueAt).getFullYear() !== new Date(now).getFullYear();
  // Next January still reads well without its year in December.
  const farAway = otherYear && Math.abs(Date.parse(dueAt) - now) > 180 * 24 * 3600 * 1000;
  const date =
    day === 'today'
      ? t('card.dueToday')
      : day === 'tomorrow'
        ? t('card.dueTomorrow')
        : format.date(dueAt, farAway ? DAY_WITH_YEAR : DAY);
  const text = status === 'overdue' ? t('card.dueLate', { date }) : date;
  const full = t(DUE_LABELS[status], { date: format.dateTime(dueAt) });
  return (
    <span
      title={full}
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap',
        // In the modal the date is a value next to its label, not a quiet hint.
        withTime && status === 'later' ? 'text-ink' : DUE_STYLES[status],
        className,
      )}
    >
      <ClockIcon width="1.15em" height="1.15em" className="shrink-0" />
      <span aria-hidden="true">
        {withTime
          ? t('card.dueWithTime', {
              date: text,
              time: format.dateTime(dueAt, { hour: '2-digit', minute: '2-digit' }),
            })
          : text}
      </span>
      <span className="sr-only">{full}</span>
    </span>
  );
}

/** "Completed" for a card without a due date. */
export function CompletedText() {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold text-success-ink">
      <CheckIcon width="1.15em" height="1.15em" className="shrink-0" />
      {t('card.completed')}
    </span>
  );
}

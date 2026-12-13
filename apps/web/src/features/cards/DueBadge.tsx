import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { useFormat, useT } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/messages';
import { cn } from '../../lib/cn';
import { CheckIcon, ClockIcon } from '../boards/icons';
import { useNow } from '../boards/now-context';
import { dueStatus, type DueStatus } from './due-status';

/** US-CARD-02 AC1 colours: grey (> 24 h), yellow (<= 24 h), red (overdue), green (completed). */
const DUE_BADGE: Record<DueStatus, { tone: BadgeTone; key: MessageKey }> = {
  done: { tone: 'green', key: 'card.dueDone' },
  overdue: { tone: 'red', key: 'card.dueOverdue' },
  soon: { tone: 'amber', key: 'card.dueSoon' },
  later: { tone: 'neutral', key: 'card.due' },
};

const SHORT_DATE: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
};

/** Due date badge (browser time zone, current locale); ticks with the board clock. */
export function DueBadge({
  dueAt,
  completedAt,
  className,
}: {
  dueAt: string;
  completedAt: string | null;
  className?: string;
}) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const { tone, key } = DUE_BADGE[dueStatus(dueAt, completedAt, now)];
  return (
    <Badge tone={tone} className={cn('gap-1', className)}>
      <ClockIcon width={12} height={12} />
      {t(key, { date: format.dateTime(dueAt, SHORT_DATE) })}
    </Badge>
  );
}

/** Green "Completed" badge for a completed card without a due date. */
export function CompletedBadge() {
  const t = useT();
  return (
    <Badge tone="green" className="gap-1">
      <CheckIcon width={12} height={12} />
      {t('card.completed')}
    </Badge>
  );
}

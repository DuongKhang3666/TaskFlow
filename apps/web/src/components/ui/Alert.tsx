import type { ReactNode } from 'react';
import { type TranslatableMessage, translateMessage } from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { AlertCircleIcon, CheckCircleIcon, InfoIcon } from './icons';

const TONES = {
  error: {
    box: 'bg-danger-soft text-danger-ink',
    Icon: AlertCircleIcon,
    role: 'alert',
  },
  success: {
    box: 'bg-success-soft text-success-ink',
    Icon: CheckCircleIcon,
    role: 'status',
  },
  info: { box: 'bg-brand-soft text-brand-ink', Icon: InfoIcon, role: 'status' },
} as const;

export type AlertTone = keyof typeof TONES;

export function Alert({
  tone = 'info',
  title,
  children,
  className,
}: {
  tone?: AlertTone;
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  const { box, Icon, role } = TONES[tone];
  return (
    <div
      role={role}
      className={cn(
        'flex gap-3 rounded-[10px] px-4 py-3 text-[15px] leading-relaxed',
        box,
        className,
      )}
    >
      <Icon width={18} height={18} className="mt-[3px] shrink-0" />
      <div className="flex flex-col gap-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}

/** Alert whose text is translated at render time, so it follows the language switch. */
export function MessageAlert({
  message,
  tone = 'error',
  title,
  className,
}: {
  message: TranslatableMessage | null | undefined;
  tone?: AlertTone;
  title?: string;
  className?: string;
}) {
  const t = useT();
  if (!message) {
    return null;
  }
  return (
    <Alert tone={tone} title={title} className={className}>
      {translateMessage(t, message)}
    </Alert>
  );
}

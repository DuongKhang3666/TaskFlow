import type { ReactNode } from 'react';
import { type TranslatableMessage, translateMessage } from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { AlertCircleIcon, CheckCircleIcon, InfoIcon } from './icons';

const TONES = {
  error: { box: 'border-red-200 bg-red-50 text-red-800', Icon: AlertCircleIcon, role: 'alert' },
  success: {
    box: 'border-green-200 bg-green-50 text-green-900',
    Icon: CheckCircleIcon,
    role: 'status',
  },
  info: { box: 'border-blue-200 bg-blue-50 text-blue-900', Icon: InfoIcon, role: 'status' },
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
    <div role={role} className={cn('flex gap-3 rounded-md border p-3 text-sm', box, className)}>
      <Icon className="mt-0.5 shrink-0" />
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

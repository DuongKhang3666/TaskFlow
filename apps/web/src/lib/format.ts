import type { Locale } from '@taskflow/shared';

/** Locale-aware formatting built on `Intl` (US-I18N-01 AC2). Pure functions; see `useFormat()`. */
export type DateInput = Date | string | number;

const dateTimeFormats = new Map<string, Intl.DateTimeFormat>();
const numberFormats = new Map<string, Intl.NumberFormat>();
const relativeFormats = new Map<string, Intl.RelativeTimeFormat>();

function cached<T>(cache: Map<string, T>, key: string, create: () => T): T {
  let value = cache.get(key);
  if (!value) {
    value = create();
    cache.set(key, value);
  }
  return value;
}

function toDate(value: DateInput): Date {
  return value instanceof Date ? value : new Date(value);
}

function dateFormatter(locale: Locale, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return cached(
    dateTimeFormats,
    `${locale}|${JSON.stringify(options)}`,
    () => new Intl.DateTimeFormat(locale, options),
  );
}

function numberFormatter(locale: Locale, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  return cached(
    numberFormats,
    `${locale}|${JSON.stringify(options)}`,
    () => new Intl.NumberFormat(locale, options),
  );
}

export function formatDate(
  locale: Locale,
  value: DateInput,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string {
  return dateFormatter(locale, options).format(toDate(value));
}

export function formatTime(
  locale: Locale,
  value: DateInput,
  options: Intl.DateTimeFormatOptions = { timeStyle: 'short' },
): string {
  return dateFormatter(locale, options).format(toDate(value));
}

export function formatDateTime(
  locale: Locale,
  value: DateInput,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' },
): string {
  return dateFormatter(locale, options).format(toDate(value));
}

export function formatNumber(
  locale: Locale,
  value: number,
  options: Intl.NumberFormatOptions = {},
): string {
  return numberFormatter(locale, options).format(value);
}

/** Up to one board-clock tick: a timestamp this far in the future is shown as "now". */
const CLOCK_SLACK_SECONDS = 90;

const RELATIVE_STEPS: ReadonlyArray<{ unit: Intl.RelativeTimeFormatUnit; seconds: number }> = [
  { unit: 'year', seconds: 365 * 24 * 3600 },
  { unit: 'month', seconds: 30 * 24 * 3600 },
  { unit: 'day', seconds: 24 * 3600 },
  { unit: 'hour', seconds: 3600 },
  { unit: 'minute', seconds: 60 },
];

/** "3 minutes ago" / "in 2 days" (`numeric: 'auto'` gives "yesterday", "now", ...). */
export function formatRelativeTime(
  locale: Locale,
  value: DateInput,
  now: number = Date.now(),
): string {
  const formatter = cached(
    relativeFormats,
    locale,
    () => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }),
  );
  const rawDiffSeconds = (toDate(value).getTime() - now) / 1000;
  // Callers often pass a clock that ticks once a minute; a fresh event can then look slightly in
  // the future. Treat that slack as "now" so a just-created item never reads "in 9 seconds".
  const diffSeconds =
    rawDiffSeconds > 0 && rawDiffSeconds < CLOCK_SLACK_SECONDS ? 0 : rawDiffSeconds;
  const abs = Math.abs(diffSeconds);
  for (const { unit, seconds } of RELATIVE_STEPS) {
    if (abs >= seconds) {
      return formatter.format(Math.round(diffSeconds / seconds), unit);
    }
  }
  return formatter.format(Math.round(diffSeconds), 'second');
}

const FILE_SIZE_UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;

/** 1536 -> "1.5 KB" (1024-based steps, localized number and unit). */
export function formatFileSize(locale: Locale, bytes: number): string {
  let value = Math.max(0, bytes);
  let index = 0;
  while (value >= 1024 && index < FILE_SIZE_UNITS.length - 1) {
    value /= 1024;
    index += 1;
  }
  return numberFormatter(locale, {
    style: 'unit',
    unit: FILE_SIZE_UNITS[index],
    unitDisplay: 'short',
    maximumFractionDigits: index === 0 ? 0 : 1,
  }).format(value);
}

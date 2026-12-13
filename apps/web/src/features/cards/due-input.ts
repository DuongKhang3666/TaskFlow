/**
 * `<input type="datetime-local">` <-> ISO 8601 UTC (US-CARD-02 AC1: the user picks a local date
 * and time, the API stores `dueAt` in UTC). Pure.
 */

const pad = (value: number) => String(value).padStart(2, '0');

/** ISO UTC -> `YYYY-MM-DDTHH:mm` in the browser time zone (`''` for none / invalid). */
export function toLocalInputValue(iso: string | null): string {
  if (iso === null) {
    return '';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** `YYYY-MM-DDTHH:mm` (local time, no offset) -> ISO UTC, or `null` when empty / invalid. */
export function fromLocalInputValue(value: string): string | null {
  // A date-time string without an offset is parsed as LOCAL time (ECMAScript Date.parse).
  const time = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)
    ? new Date(value).getTime()
    : Number.NaN;
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

/** Default suggestion when no due date is set: tomorrow at 12:00 local time. */
export function defaultDueInputValue(now: number): string {
  const date = new Date(now);
  date.setDate(date.getDate() + 1);
  date.setHours(12, 0, 0, 0);
  return toLocalInputValue(date.toISOString());
}

/** Name of the browser time zone, for the hint under the picker (e.g. `Asia/Ho_Chi_Minh`). */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

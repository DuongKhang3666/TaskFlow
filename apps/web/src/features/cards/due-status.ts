/** Due badge state (spec 8.8 / A8: "due soon" = within the next 24 hours). Pure. */
export type DueStatus = 'done' | 'overdue' | 'soon' | 'later';

const DAY_MS = 24 * 60 * 60 * 1000;

export function dueStatus(dueAt: string, completedAt: string | null, now: number): DueStatus {
  if (completedAt !== null) {
    return 'done';
  }
  const due = Date.parse(dueAt);
  if (due < now) {
    return 'overdue';
  }
  return due - now <= DAY_MS ? 'soon' : 'later';
}

function startOfLocalDay(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** "Today" / "tomorrow" in the browser time zone, else `null`. */
export function dueDay(dueAt: string, now: number): 'today' | 'tomorrow' | null {
  // Rounded: a day is 23 or 25 hours long when the clocks change.
  const days = Math.round((startOfLocalDay(Date.parse(dueAt)) - startOfLocalDay(now)) / DAY_MS);
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : null;
}

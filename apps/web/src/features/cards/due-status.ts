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

import { describe, expect, it } from 'vitest';
import { dueDay, dueStatus } from './due-status';

const local = (day: number, hour: number, minute = 0) => new Date(2026, 5, day, hour, minute);
const now = local(10, 15).getTime();

describe('dueStatus', () => {
  it('follows the 24 hour rule of spec 8.8', () => {
    expect(dueStatus(new Date(now - 1).toISOString(), null, now)).toBe('overdue');
    expect(dueStatus(new Date(now).toISOString(), null, now)).toBe('soon');
    expect(dueStatus(new Date(now + 24 * 3600_000).toISOString(), null, now)).toBe('soon');
    expect(dueStatus(new Date(now + 24 * 3600_000 + 1).toISOString(), null, now)).toBe('later');
  });

  it('is done once completed, even when late', () => {
    expect(dueStatus(local(1, 9).toISOString(), local(2, 9).toISOString(), now)).toBe('done');
  });
});

describe('dueDay', () => {
  it('uses local calendar days, not 24 hour steps', () => {
    expect(dueDay(local(10, 23, 59).toISOString(), now)).toBe('today');
    expect(dueDay(local(11, 0).toISOString(), now)).toBe('tomorrow');
    expect(dueDay(local(11, 23).toISOString(), now)).toBe('tomorrow');
    expect(dueDay(local(12, 0).toISOString(), now)).toBeNull();
    expect(dueDay(local(9, 23).toISOString(), now)).toBeNull();
  });
});

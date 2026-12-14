import { describe, expect, it } from 'vitest';
import { defaultDueInputValue, fromLocalInputValue, toLocalInputValue } from './due-input';

describe('due input conversion', () => {
  it('round-trips a local date-time through ISO UTC', () => {
    const iso = fromLocalInputValue('2026-03-05T09:30');
    expect(iso).not.toBeNull();
    expect(toLocalInputValue(iso)).toBe('2026-03-05T09:30');
  });

  it('interprets the input as local time', () => {
    expect(fromLocalInputValue('2026-03-05T09:30')).toBe(new Date(2026, 2, 5, 9, 30).toISOString());
  });

  it('accepts seconds and rejects other shapes', () => {
    expect(fromLocalInputValue('2026-03-05T09:30:15')).not.toBeNull();
    expect(fromLocalInputValue('')).toBeNull();
    expect(fromLocalInputValue('2026-03-05')).toBeNull();
    expect(fromLocalInputValue('2026-13-45T99:99')).toBeNull();
  });

  it('returns an empty string for none or invalid ISO', () => {
    expect(toLocalInputValue(null)).toBe('');
    expect(toLocalInputValue('garbage')).toBe('');
  });

  it('suggests tomorrow at 12:00 local time', () => {
    expect(defaultDueInputValue(new Date(2026, 0, 31, 18, 45).getTime())).toBe('2026-02-01T12:00');
  });
});

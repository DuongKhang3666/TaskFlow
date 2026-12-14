import { describe, expect, it } from 'vitest';
import { formatFileSize, formatNumber, formatRelativeTime } from './format';

describe('formatFileSize', () => {
  it('steps through units in 1024s', () => {
    expect(formatFileSize('en', 0)).toMatch(/^0\s?byte|^0\s?B/i);
    expect(formatFileSize('en', 1536)).toMatch(/1\.5\s?KB/i);
    expect(formatFileSize('en', 5 * 1024 * 1024)).toMatch(/^5\s?MB/i);
  });

  it('localizes the decimal separator', () => {
    expect(formatFileSize('vi', 1536)).toContain('1,5');
    expect(formatFileSize('en', 1536)).toContain('1.5');
  });

  it('clamps negative sizes to zero', () => {
    expect(formatFileSize('en', -10)).toMatch(/^0/);
  });
});

describe('formatRelativeTime', () => {
  const now = Date.parse('2026-06-01T12:00:00.000Z');

  it('formats past and future', () => {
    expect(formatRelativeTime('en', now - 5 * 60_000, now)).toBe('5 minutes ago');
    expect(formatRelativeTime('en', now + 2 * 86_400_000, now)).toBe('in 2 days');
  });

  it('uses "now" for sub-second differences', () => {
    expect(formatRelativeTime('en', now, now)).toBe('now');
  });

  it('shows a timestamp slightly ahead of a coarse clock as "now", not in the future', () => {
    expect(formatRelativeTime('en', now + 9_000, now)).toBe('now');
    expect(formatRelativeTime('en', now + 5 * 60_000, now)).toBe('in 5 minutes');
  });
});

describe('formatNumber', () => {
  it('groups digits per locale', () => {
    expect(formatNumber('en', 1234567)).toBe('1,234,567');
    expect(formatNumber('vi', 1234567)).toBe('1.234.567');
  });
});

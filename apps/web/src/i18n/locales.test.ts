import { describe, expect, it } from 'vitest';
import { en } from './locales/en';
import { vi as vietnamese } from './locales/vi';
import { decodeMessage, encodeMessage, ERROR_MESSAGE_KEYS } from './error-messages';

type Tree = { readonly [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      out[path] = value;
    } else {
      Object.assign(out, flatten(value, path));
    }
  }
  return out;
}

const viFlat = flatten(vietnamese as unknown as Tree);
const enFlat = flatten(en as unknown as Tree);
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('locales', () => {
  it('have exactly the same keys', () => {
    expect(Object.keys(enFlat).sort()).toEqual(Object.keys(viFlat).sort());
  });

  it('use the same {placeholders} in both languages', () => {
    for (const [key, text] of Object.entries(viFlat)) {
      expect(placeholders(enFlat[key] ?? ''), key).toEqual(placeholders(text));
    }
  });

  it('have no empty strings', () => {
    for (const [key, text] of [...Object.entries(viFlat), ...Object.entries(enFlat)]) {
      expect(text.trim(), key).not.toBe('');
    }
  });

  it('define a message for every error code key', () => {
    for (const key of Object.values(ERROR_MESSAGE_KEYS)) {
      expect(viFlat[key], key).toBeDefined();
    }
  });
});

describe('message transport', () => {
  it('round-trips key and params', () => {
    const message = { key: 'errors.RATE_LIMITED_RETRY', params: { seconds: 5 } } as const;
    expect(decodeMessage(encodeMessage(message))).toEqual(message);
    expect(decodeMessage(encodeMessage({ key: 'errors.UNKNOWN' }))).toEqual({
      key: 'errors.UNKNOWN',
      params: undefined,
    });
  });

  it('rejects text that is not a key', () => {
    expect(decodeMessage('Not a key')).toBeNull();
  });
});

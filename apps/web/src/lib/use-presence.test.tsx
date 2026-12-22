import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Presence, usePresence } from './use-presence';

let root: Root;
let seen: Presence;

function Probe({ open }: { open: boolean }) {
  const presence = usePresence(open, 100);
  return <span ref={() => void (seen = presence)} />;
}

const render = (open: boolean) => act(() => root.render(<Probe open={open} />));

function mockReducedMotion(matches: boolean) {
  vi.stubGlobal('matchMedia', () => ({ matches }));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('usePresence', () => {
  it('starts unmounted when closed and mounts at once when opened', () => {
    render(false);
    expect(seen.mounted).toBe(false);
    render(true);
    expect(seen).toEqual({ mounted: true, state: 'open' });
  });

  it('stays mounted as "closing" until the duration has passed', () => {
    render(true);
    render(false);
    expect(seen).toEqual({ mounted: true, state: 'closing' });
    act(() => void vi.advanceTimersByTime(99));
    expect(seen.mounted).toBe(true);
    act(() => void vi.advanceTimersByTime(1));
    expect(seen.mounted).toBe(false);
  });

  it('cancels the exit when reopened half-way', () => {
    render(true);
    render(false);
    act(() => void vi.advanceTimersByTime(50));
    render(true);
    act(() => void vi.advanceTimersByTime(500));
    expect(seen).toEqual({ mounted: true, state: 'open' });
  });

  it('unmounts immediately with reduced motion', () => {
    mockReducedMotion(true);
    render(true);
    render(false);
    expect(seen.mounted).toBe(false);
  });
});

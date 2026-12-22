import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n/I18nProvider';
import { Modal } from './Modal';

let root: Root;
let opener: HTMLButtonElement;

const render = (node: ReactNode) => act(() => root.render(<I18nProvider>{node}</I18nProvider>));
const dialog = () => document.querySelector('[role="dialog"]');

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  opener = document.createElement('button');
  const host = document.createElement('div');
  document.body.append(opener, host);
  opener.focus();
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Modal', () => {
  it('releases focus at once, animates out with its last content, then calls onExited', () => {
    const onExited = vi.fn();
    const modal = (open: boolean, title: string) => (
      <Modal open={open} onClose={() => undefined} title={title} onExited={onExited}>
        <input />
      </Modal>
    );
    render(modal(true, 'Delete Ann?'));
    expect(document.activeElement?.tagName).toBe('INPUT');
    expect(document.body.style.overflow).toBe('hidden');

    render(modal(false, 'Delete ?'));
    expect(document.activeElement).toBe(opener);
    expect(document.body.style.overflow).toBe('');
    expect(dialog()?.textContent).toContain('Delete Ann?');
    expect(onExited).not.toHaveBeenCalled();

    act(() => void vi.runAllTimers());
    expect(dialog()).toBeNull();
    expect(onExited).toHaveBeenCalledTimes(1);
  });

  it('returns focus to the opener when a child takes it with autoFocus', () => {
    const modal = (open: boolean) => (
      <Modal open={open} onClose={() => undefined} title="Invite">
        <button type="button" />
        <input autoFocus />
      </Modal>
    );
    render(modal(true));
    expect(document.activeElement?.tagName).toBe('INPUT');
    render(modal(false));
    expect(document.activeElement).toBe(opener);

    render(null);
    render(modal(true)); // open on its first render, then dropped by the parent
    expect(document.activeElement?.tagName).toBe('INPUT');
    render(null);
    expect(document.activeElement).toBe(opener);
  });

  it('restores focus and scrolling when the parent unmounts it abruptly', () => {
    render(<Modal open onClose={() => undefined} title="Card" tone="ORANGE" />);
    expect(dialog()?.getAttribute('data-tone')).toBe('ORANGE');
    render(null);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(document.body.style.overflow).toBe('');
  });

  it('keeps the page locked while another dialog is still open', () => {
    const pair = (first: boolean) => (
      <>
        <Modal open={first} onClose={() => undefined} title="One" />
        <Modal open onClose={() => undefined} title="Two" />
      </>
    );
    render(pair(true));
    render(pair(false));
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('sends Esc to the topmost dialog only', () => {
    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    render(
      <>
        <Modal open onClose={closeOuter} title="Outer" />
        <Modal open onClose={closeInner} title="Inner" />
      </>,
    );
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(closeInner).toHaveBeenCalledTimes(1);
    expect(closeOuter).not.toHaveBeenCalled();
  });
});

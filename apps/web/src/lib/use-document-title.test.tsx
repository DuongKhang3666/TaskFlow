import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDocumentTitle, setTitleBadge, useDocumentTitle } from './use-document-title';

let root: Root;

function Page({ title, children }: { title: string | null; children?: ReactNode }) {
  useDocumentTitle(title);
  return children;
}

const render = (node: ReactNode) => act(() => root.render(node));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  setTitleBadge(0);
  vi.unstubAllGlobals();
});

describe('formatDocumentTitle', () => {
  it('puts the unread count first and caps it', () => {
    expect(formatDocumentTitle('Sprint 12', 0)).toBe('Sprint 12 · TaskFlow');
    expect(formatDocumentTitle('Sprint 12', 3)).toBe('(3) Sprint 12 · TaskFlow');
    expect(formatDocumentTitle(null, 120)).toBe('(99+) TaskFlow');
  });
});

describe('useDocumentTitle', () => {
  it('follows the title, the badge and the unmount', () => {
    render(<Page title="A" />);
    expect(document.title).toBe('A · TaskFlow');
    setTitleBadge(2);
    render(<Page title="B" />);
    expect(document.title).toBe('(2) B · TaskFlow');
    render(null);
    expect(document.title).toBe('(2) TaskFlow');
  });

  it('lets a nested page override its parent, even when both mount together', () => {
    render(
      <Page title="Board">
        <Page title="Card" />
      </Page>,
    );
    expect(document.title).toBe('Card · TaskFlow');
    render(<Page title="Board" />);
    expect(document.title).toBe('Board · TaskFlow');
  });

  it('shows the parent title while the nested one is loading', () => {
    render(
      <Page title="Board">
        <Page title={null} />
      </Page>,
    );
    expect(document.title).toBe('Board · TaskFlow');
  });
});

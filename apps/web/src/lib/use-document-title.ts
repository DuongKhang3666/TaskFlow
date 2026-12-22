import { useEffect, useState } from 'react';

const APP_NAME = 'TaskFlow';
const MAX_BADGE = 99;

interface TitleEntry {
  order: number;
  title: string | null;
}

/** Mounted titles. The one rendered last wins, so a dialog route overrides the page under it. */
const entries = new Map<number, TitleEntry>();
let nextOrder = 0;
let badge = 0;

/** "(3) Sprint 12 · TaskFlow" */
export function formatDocumentTitle(title: string | null, count: number): string {
  const prefix = count > 0 ? `(${count > MAX_BADGE ? `${MAX_BADGE}+` : count}) ` : '';
  return `${prefix}${title ? `${title} · ${APP_NAME}` : APP_NAME}`;
}

function sync(): void {
  let current: TitleEntry | null = null;
  for (const entry of entries.values()) {
    if (entry.title && (!current || entry.order > current.order)) {
      current = entry;
    }
  }
  document.title = formatDocumentTitle(current?.title ?? null, badge);
}

/**
 * Sets the tab title while mounted. `null` (still loading) falls back to the parent page's title,
 * then to the app name. Nested callers may mount in any effect order: order is taken at render.
 */
export function useDocumentTitle(title: string | null): void {
  const [order] = useState(() => nextOrder++);
  useEffect(() => {
    entries.set(order, { order, title });
    sync();
    return () => {
      entries.delete(order);
      sync();
    };
  }, [order, title]);
}

/** Unread notifications shown in front of every title; 0 removes the prefix. */
export function setTitleBadge(count: number): void {
  badge = Math.max(0, Math.floor(count));
  sync();
}

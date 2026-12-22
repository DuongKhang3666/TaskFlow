import type {
  CommentDto,
  Paginated,
  ServerToClientPayloads,
  SocketEnvelope,
} from '@taskflow/shared';
import type { InfiniteData } from '@tanstack/react-query';
import { OPTIMISTIC_TIMESTAMP } from '../boards/board-cache';

/**
 * Pure, React-free updates of a card's comment thread `['card', cardId, 'comments']`
 * (`InfiniteData<Paginated<CommentDto>>`, newest first, spec 6.4). Same rules as `board-cache.ts`:
 *
 * - Every function returns the SAME object when nothing changes (no re-render).
 * - New comments go to the top of the first page; pages are never re-sorted, so a comment of
 *   this tab stays on top even when the client clock is behind (US-CARD-05 AC1). Cursors stay
 *   valid: they point at the last comment of the page as the server returned it.
 * - An optimistic comment has `updatedAt = OPTIMISTIC_TIMESTAMP` (epoch): any server version wins
 *   the "apply when `incoming.updatedAt >= cached.updatedAt`" rule (spec 5.6), and the "(edited)"
 *   marker (`updatedAt > createdAt`) stays hidden. `createdAt` is the client time (display only).
 */
export type CommentThread = InfiniteData<Paginated<CommentDto>, string | null>;

/** Every comment of the loaded pages, newest first, without duplicates. */
export function threadComments(thread: Pick<CommentThread, 'pages'>): CommentDto[] {
  const seen = new Set<string>();
  const comments: CommentDto[] = [];
  for (const page of thread.pages) {
    for (const comment of page.items) {
      if (!seen.has(comment.id)) {
        seen.add(comment.id);
        comments.push(comment);
      }
    }
  }
  return comments;
}

export function findComment(thread: CommentThread, commentId: string): CommentDto | undefined {
  for (const page of thread.pages) {
    const found = page.items.find((comment) => comment.id === commentId);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** Created by this tab, the server has not answered yet (shown as "sending"). */
export function isCommentPending(comment: CommentDto): boolean {
  return comment.updatedAt === OPTIMISTIC_TIMESTAMP;
}

/** "(edited)" marker (US-CARD-05 AC4). */
export function isEdited(comment: CommentDto): boolean {
  return comment.updatedAt > comment.createdAt;
}

/** Applies `update` to the comment wherever it is; same thread when nothing changed. */
function mapComment(
  thread: CommentThread,
  commentId: string,
  update: (comment: CommentDto) => CommentDto,
): CommentThread {
  let changed = false;
  const pages = thread.pages.map((page) => {
    const index = page.items.findIndex((comment) => comment.id === commentId);
    const current = index === -1 ? undefined : page.items[index];
    if (current === undefined) {
      return page;
    }
    const next = update(current);
    if (next === current) {
      return page;
    }
    changed = true;
    const items = page.items.slice();
    items[index] = next;
    return { ...page, items };
  });
  return changed ? { ...thread, pages } : thread;
}

/** Puts a new comment on top; no-op when it is already in the thread or nothing is loaded. */
export function prependComment(thread: CommentThread, comment: CommentDto): CommentThread {
  const [first, ...rest] = thread.pages;
  if (first === undefined || findComment(thread, comment.id)) {
    return thread;
  }
  return { ...thread, pages: [{ ...first, items: [comment, ...first.items] }, ...rest] };
}

/** Server version of a comment: no-op when it is gone or older than the cached one (rule 3). */
export function replaceComment(thread: CommentThread, comment: CommentDto): CommentThread {
  return mapComment(thread, comment.id, (current) =>
    current === comment || comment.updatedAt < current.updatedAt ? current : comment,
  );
}

/**
 * Server answer to this tab's own create: replaces the optimistic comment, or puts it back on
 * top when a refetch dropped it meanwhile (the server had not committed it yet).
 */
export function commitCreatedComment(thread: CommentThread, comment: CommentDto): CommentThread {
  return findComment(thread, comment.id)
    ? replaceComment(thread, comment)
    : prependComment(thread, comment);
}

/** New text and the people it mentions (they always change together). */
export function patchComment(
  thread: CommentThread,
  commentId: string,
  { body, mentions }: Pick<CommentDto, 'body' | 'mentions'>,
): CommentThread {
  return mapComment(thread, commentId, (current) =>
    current.body === body && current.mentions === mentions
      ? current
      : { ...current, body, mentions },
  );
}

export function removeComment(thread: CommentThread, commentId: string): CommentThread {
  if (!findComment(thread, commentId)) {
    return thread;
  }
  return {
    ...thread,
    pages: thread.pages.map((page) =>
      page.items.some((comment) => comment.id === commentId)
        ? { ...page, items: page.items.filter((comment) => comment.id !== commentId) }
        : page,
    ),
  };
}

/**
 * Undo of a comment delete: puts the comment back on the page, and right after the neighbour, it
 * had in the snapshot (first of the page when that neighbour is gone too). No-op when it is back.
 */
export function reinsertComment(
  thread: CommentThread,
  snapshot: CommentThread,
  commentId: string,
): CommentThread {
  if (findComment(thread, commentId)) {
    return thread;
  }
  const pageIndex = snapshot.pages.findIndex((page) =>
    page.items.some((comment) => comment.id === commentId),
  );
  const snapshotPage = snapshot.pages[pageIndex];
  const previous = snapshotPage?.items.find((comment) => comment.id === commentId);
  if (!snapshotPage || !previous || thread.pages.length === 0) {
    return thread;
  }
  const targetIndex = Math.min(pageIndex, thread.pages.length - 1);
  const pages = thread.pages.map((page, index) => {
    if (index !== targetIndex) {
      return page;
    }
    const before = snapshotPage.items.slice(0, snapshotPage.items.indexOf(previous)).reverse();
    const anchor = before.find((comment) => page.items.some((item) => item.id === comment.id));
    const at = anchor ? page.items.findIndex((item) => item.id === anchor.id) + 1 : 0;
    return { ...page, items: [...page.items.slice(0, at), previous, ...page.items.slice(at)] };
  });
  return { ...thread, pages };
}

// --- realtime (spec 9.4 comment:*) ----------------------------------------------------------------

export type CommentEventName = 'comment:created' | 'comment:updated' | 'comment:deleted';

/** A comment room event with its name, so `switch (event.name)` narrows `envelope.data`. */
export type CommentEvent = {
  [K in CommentEventName]: { name: K; envelope: SocketEnvelope<ServerToClientPayloads[K]> };
}[CommentEventName];

export interface CommentEventContext {
  /** This tab has an optimistic mutation of this comment in flight. */
  isInFlight: (id: string) => boolean;
  /** The server reported this comment as deleted (tombstone). */
  isDeleted: (id: string) => boolean;
}

export interface CommentEventOutcome {
  /** The new thread; the SAME object when nothing changed. */
  thread: CommentThread;
  /** Refetch the thread once this tab's mutations settled (in-flight conflict). */
  refetch: boolean;
}

export function commentEventCardId(event: CommentEvent): string {
  return event.name === 'comment:deleted'
    ? event.envelope.data.cardId
    : event.envelope.data.comment.cardId;
}

/**
 * Applies a `comment:*` event of ANOTHER client (own echoes and duplicates are dropped by the
 * caller, spec 5.6 rules 1-2) to the thread of the event's card:
 * - created: on top, unless known (a refetch already brought it) or deleted meanwhile;
 * - updated: replaced when not older (rule 3); a comment on a page not loaded yet is ignored,
 *   that page will arrive fresh;
 * - deleted: removed.
 * A comment with an optimistic mutation of this tab in flight is left alone and refetched later.
 */
export function applyCommentEvent(
  thread: CommentThread,
  event: CommentEvent,
  ctx: CommentEventContext,
): CommentEventOutcome {
  const same: CommentEventOutcome = { thread, refetch: false };
  switch (event.name) {
    case 'comment:created':
    case 'comment:updated': {
      const { comment } = event.envelope.data;
      if (ctx.isDeleted(comment.id)) {
        return same;
      }
      if (findComment(thread, comment.id)) {
        return ctx.isInFlight(comment.id)
          ? { thread, refetch: true }
          : { thread: replaceComment(thread, comment), refetch: false };
      }
      return event.name === 'comment:created'
        ? { thread: prependComment(thread, comment), refetch: false }
        : same;
    }
    case 'comment:deleted':
      return { thread: removeComment(thread, event.envelope.data.commentId), refetch: false };
  }
}

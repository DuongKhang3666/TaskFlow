/** Revisions seen when an access check started (opaque to callers). */
export interface AccessCheck {
  readonly userId: string;
  readonly userRevision: number;
  readonly deletionRevision: number;
}

interface PendingUser {
  /** Access checks of this user currently waiting for their query. */
  checks: number;
  /** Bumped when this user loses access to a workspace. */
  revision: number;
}

/**
 * In-memory bookkeeping that closes two races between `board:join` and access revocation
 * on this API instance. With several instances (Redis adapter, ADR-30) RealtimeGateway repeats every
 * revocation on each of them, so each tracker covers the joins running on its own instance.
 *
 * 1. Join vs revocation. `board:join` checks access (DB query), THEN joins the room. If access is
 *    revoked while that query is in flight, the listener's `socketsLeave` runs before the socket is
 *    in the room and the join would land afterwards. So a join brackets its query with
 *    `beginCheck()` / `endCheck()` and re-checks when `isStale()` says a revocation that may
 *    concern it happened meanwhile (the revocation is committed by then, so the re-check
 *    answers 404):
 *    - member removed / left -> `revokeUser(userId)`: only pending joins of THAT user re-check;
 *    - board / workspace deleted -> `revokeAll()`: every pending join re-checks (the join does not
 *      know the workspace of its board before the query; deletions are rare).
 *    Per-user revisions exist only while the user has a check in flight, so memory stays bounded.
 *
 * 2. Boards the event does not list. `workspace.member_removed` carries the board ids read inside
 *    the removal transaction; a board created concurrently may be missing. `boardsOf()` adds every
 *    board of that workspace a socket has joined on this instance.
 *
 * All methods are synchronous: the listener must revoke before any other event is broadcast.
 */
export class BoardAccessTracker {
  private deletionRevision = 0;
  private readonly pendingUsers = new Map<string, PendingUser>();
  /** boardId -> workspaceId of every board joined through this instance (boards never move). */
  private readonly workspaceOfBoard = new Map<string, string>();

  /** Call right before the access query of a join; pair with `endCheck()` in a `finally`. */
  beginCheck(userId: string): AccessCheck {
    let pending = this.pendingUsers.get(userId);
    if (!pending) {
      pending = { checks: 0, revision: 0 };
      this.pendingUsers.set(userId, pending);
    }
    pending.checks += 1;
    return { userId, userRevision: pending.revision, deletionRevision: this.deletionRevision };
  }

  /** True when access of `check.userId` may have been revoked since `beginCheck()`. */
  isStale(check: AccessCheck): boolean {
    const pending = this.pendingUsers.get(check.userId);
    return (
      this.deletionRevision !== check.deletionRevision ||
      pending === undefined ||
      pending.revision !== check.userRevision
    );
  }

  endCheck(check: AccessCheck): void {
    const pending = this.pendingUsers.get(check.userId);
    if (!pending) {
      return;
    }
    pending.checks -= 1;
    if (pending.checks <= 0) {
      this.pendingUsers.delete(check.userId);
    }
  }

  /** `userId` lost access to a workspace (removed / left). Call before leaving rooms. */
  revokeUser(userId: string): void {
    const pending = this.pendingUsers.get(userId);
    if (pending) {
      pending.revision += 1;
    }
  }

  /** A board or workspace was deleted. Call before emptying its rooms. */
  revokeAll(): void {
    this.deletionRevision += 1;
  }

  rememberBoard(boardId: string, workspaceId: string): void {
    this.workspaceOfBoard.set(boardId, workspaceId);
  }

  workspaceOf(boardId: string): string | undefined {
    return this.workspaceOfBoard.get(boardId);
  }

  /** Union of `knownBoardIds` and the boards of `workspaceId` joined through this instance. */
  boardsOf(workspaceId: string, knownBoardIds: readonly string[] = []): string[] {
    const boardIds = new Set(knownBoardIds);
    for (const [boardId, owner] of this.workspaceOfBoard) {
      if (owner === workspaceId) {
        boardIds.add(boardId);
      }
    }
    return [...boardIds];
  }

  forgetBoards(boardIds: readonly string[]): void {
    for (const boardId of boardIds) {
      this.workspaceOfBoard.delete(boardId);
    }
  }
}

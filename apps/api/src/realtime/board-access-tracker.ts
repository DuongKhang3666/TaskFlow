/**
 * In-memory bookkeeping that closes two races between `board:join` and access revocation
 * (single API instance, ADR-18).
 *
 * 1. Join vs revocation. `board:join` checks access (DB query), THEN joins the room. If a member is
 *    removed while that query is in flight, the listener's `socketsLeave` runs before the socket is
 *    in the room and the join would land afterwards. Every revocation bumps `revision`
 *    synchronously; a join that sees a different revision after its query re-checks access
 *    (the removal is committed by then, so the re-check answers 404).
 *
 * 2. Boards the event does not list. `workspace.member_removed` carries the board ids read inside
 *    the removal transaction; a board created concurrently may be missing. `boardsOf()` adds every
 *    board of that workspace a socket has joined on this instance.
 *
 * All methods are synchronous: the listener must revoke before any other event is broadcast.
 */
export class BoardAccessTracker {
  private revisionValue = 0;
  /** boardId -> workspaceId of every board joined through this instance (boards never move). */
  private readonly workspaceOfBoard = new Map<string, string>();

  /** Changes whenever access may have been taken away from someone. */
  get revision(): number {
    return this.revisionValue;
  }

  /** Call synchronously, before leaving rooms, on every revocation (member removed, deletions). */
  bumpRevision(): void {
    this.revisionValue += 1;
  }

  rememberBoard(boardId: string, workspaceId: string): void {
    this.workspaceOfBoard.set(boardId, workspaceId);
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

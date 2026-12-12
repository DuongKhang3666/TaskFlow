import { BoardAccessTracker } from './board-access-tracker';

describe('BoardAccessTracker', () => {
  describe('access checks', () => {
    it('a check is fresh when nothing was revoked meanwhile', () => {
      const tracker = new BoardAccessTracker();
      const check = tracker.beginCheck('u1');

      expect(tracker.isStale(check)).toBe(false);
    });

    it('revoking a user makes only the pending checks of that user stale', () => {
      const tracker = new BoardAccessTracker();
      const mine = tracker.beginCheck('u1');
      const mineToo = tracker.beginCheck('u1');
      const other = tracker.beginCheck('u2');

      tracker.revokeUser('u1');

      expect(tracker.isStale(mine)).toBe(true);
      expect(tracker.isStale(mineToo)).toBe(true);
      expect(tracker.isStale(other)).toBe(false);
    });

    it('a check started after the revocation is fresh', () => {
      const tracker = new BoardAccessTracker();
      const before = tracker.beginCheck('u1');
      tracker.revokeUser('u1');

      const after = tracker.beginCheck('u1');

      expect(tracker.isStale(before)).toBe(true);
      expect(tracker.isStale(after)).toBe(false);
    });

    it('a deletion makes every pending check stale', () => {
      const tracker = new BoardAccessTracker();
      const a = tracker.beginCheck('u1');
      const b = tracker.beginCheck('u2');

      tracker.revokeAll();

      expect(tracker.isStale(a)).toBe(true);
      expect(tracker.isStale(b)).toBe(true);
      expect(tracker.isStale(tracker.beginCheck('u1'))).toBe(false);
    });

    it('keeps the user entry while one of its checks is pending, then drops it', () => {
      const tracker = new BoardAccessTracker();
      const first = tracker.beginCheck('u1');
      const second = tracker.beginCheck('u1');

      tracker.endCheck(first);
      tracker.revokeUser('u1');
      expect(tracker.isStale(second)).toBe(true);

      tracker.endCheck(second);
      // Revoking a user without pending checks records nothing (bounded memory).
      tracker.revokeUser('u1');
      expect(tracker.isStale(tracker.beginCheck('u1'))).toBe(false);
    });

    it('treats an ended check as stale (fail closed)', () => {
      const tracker = new BoardAccessTracker();
      const check = tracker.beginCheck('u1');
      tracker.endCheck(check);

      expect(tracker.isStale(check)).toBe(true);
      expect(() => tracker.endCheck(check)).not.toThrow();
    });
  });

  it('unions the known board ids with the joined boards of the same workspace only', () => {
    const tracker = new BoardAccessTracker();
    tracker.rememberBoard('b1', 'w1');
    tracker.rememberBoard('b2', 'w1');
    tracker.rememberBoard('b3', 'w2');

    expect(tracker.boardsOf('w1', ['b1', 'b9']).sort()).toEqual(['b1', 'b2', 'b9']);
    expect(tracker.boardsOf('w2')).toEqual(['b3']);
    expect(tracker.boardsOf('w3')).toEqual([]);
  });

  it('forgets deleted boards', () => {
    const tracker = new BoardAccessTracker();
    tracker.rememberBoard('b1', 'w1');
    tracker.rememberBoard('b2', 'w1');

    tracker.forgetBoards(['b1']);

    expect(tracker.boardsOf('w1')).toEqual(['b2']);
  });
});

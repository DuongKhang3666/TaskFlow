import { BoardAccessTracker } from './board-access-tracker';

describe('BoardAccessTracker', () => {
  it('bumps the revision', () => {
    const tracker = new BoardAccessTracker();
    const before = tracker.revision;

    tracker.bumpRevision();

    expect(tracker.revision).toBe(before + 1);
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

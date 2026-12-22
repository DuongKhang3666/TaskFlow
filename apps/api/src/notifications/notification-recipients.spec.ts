import {
  cardAssignedRecipients,
  COMMENT_EXCERPT_MAX,
  commentAddedRecipients,
  commentExcerpt,
  computeRecipients,
  dueSoonRecipients,
  mentionedRecipients,
} from './notification-recipients';

const ACTOR = 'actor';
const A = 'user-a';
const B = 'user-b';
const C = 'user-c';
const GONE = 'former-member';

const members = (...ids: string[]) => new Set(ids);

describe('computeRecipients', () => {
  it('excludes the actor', () => {
    expect(computeRecipients([ACTOR, A], { actorId: ACTOR, memberIds: members(ACTOR, A) })).toEqual(
      [A],
    );
  });

  it('excludes users that are no longer members', () => {
    expect(computeRecipients([A, GONE], { actorId: ACTOR, memberIds: members(A) })).toEqual([A]);
  });

  it('never returns duplicates and keeps first-seen order', () => {
    expect(
      computeRecipients([B, A, B, A, C], { actorId: null, memberIds: members(A, B, C) }),
    ).toEqual([B, A, C]);
  });

  it('ignores null / undefined candidates', () => {
    expect(
      computeRecipients([null, undefined, A], { actorId: null, memberIds: members(A) }),
    ).toEqual([A]);
  });
});

describe('cardAssignedRecipients (CARD_ASSIGNED)', () => {
  it('notifies the assignee', () => {
    expect(cardAssignedRecipients(A, { actorId: ACTOR, memberIds: members(A, ACTOR) })).toEqual([
      A,
    ]);
  });

  it('does not notify a self-assignment (US-CARD-03 AC1)', () => {
    expect(cardAssignedRecipients(ACTOR, { actorId: ACTOR, memberIds: members(ACTOR) })).toEqual(
      [],
    );
  });

  it('does not notify an assignee removed from the workspace meanwhile', () => {
    expect(cardAssignedRecipients(GONE, { actorId: ACTOR, memberIds: members(ACTOR) })).toEqual([]);
  });
});

describe('commentAddedRecipients (COMMENT_ADDED)', () => {
  it('assignees + creator, minus the author', () => {
    expect(
      commentAddedRecipients({ assigneeIds: [A, ACTOR], createdById: B }, [], {
        actorId: ACTOR,
        memberIds: members(A, B, ACTOR),
      }),
    ).toEqual([A, B]);
  });

  it('the creator who is also an assignee is notified once', () => {
    expect(
      commentAddedRecipients({ assigneeIds: [A, B], createdById: A }, [], {
        actorId: ACTOR,
        memberIds: members(A, B),
      }),
    ).toEqual([A, B]);
  });

  it('keeps only current members and tolerates a deleted creator (null)', () => {
    expect(
      commentAddedRecipients({ assigneeIds: [GONE, A], createdById: null }, [], {
        actorId: ACTOR,
        memberIds: members(A),
      }),
    ).toEqual([A]);
  });

  it('nobody when the author is the only assignee and creator', () => {
    expect(
      commentAddedRecipients({ assigneeIds: [ACTOR], createdById: ACTOR }, [], {
        actorId: ACTOR,
        memberIds: members(ACTOR),
      }),
    ).toEqual([]);
  });

  it('people mentioned in the comment are left out: they get MENTIONED (US-CARD-07 AC3)', () => {
    expect(
      commentAddedRecipients({ assigneeIds: [A, B], createdById: C }, [A, C], {
        actorId: ACTOR,
        memberIds: members(A, B, C),
      }),
    ).toEqual([B]);
  });
});

describe('mentionedRecipients (MENTIONED)', () => {
  it('mentioned members once, never the author nor a former member', () => {
    expect(
      mentionedRecipients([A, ACTOR, GONE, A, B], {
        actorId: ACTOR,
        memberIds: members(ACTOR, A, B),
      }),
    ).toEqual([A, B]);
  });
});

describe('dueSoonRecipients (CARD_DUE_SOON)', () => {
  it('every assignee that is still a member, not the creator', () => {
    expect(
      dueSoonRecipients({ assigneeIds: [A, B, GONE], createdById: C }, members(A, B, C)),
    ).toEqual([A, B]);
  });

  it('falls back to the creator when there is no assignee', () => {
    expect(dueSoonRecipients({ assigneeIds: [], createdById: C }, members(C))).toEqual([C]);
  });

  it('falls back to the creator when no assignee is still a member', () => {
    expect(dueSoonRecipients({ assigneeIds: [GONE], createdById: C }, members(C))).toEqual([C]);
  });

  it('nobody when the creator left the workspace or was deleted', () => {
    expect(dueSoonRecipients({ assigneeIds: [], createdById: GONE }, members(A))).toEqual([]);
    expect(dueSoonRecipients({ assigneeIds: [], createdById: null }, members(A))).toEqual([]);
  });

  it('dedupes assignees', () => {
    expect(dueSoonRecipients({ assigneeIds: [A, A], createdById: null }, members(A))).toEqual([A]);
  });
});

describe('commentExcerpt', () => {
  it('keeps a short body, collapsing whitespace and newlines', () => {
    expect(commentExcerpt('  Looks\n\n good   to me ')).toBe('Looks good to me');
  });

  it(`cuts long bodies to ${COMMENT_EXCERPT_MAX} characters ending with an ellipsis`, () => {
    const excerpt = commentExcerpt('x'.repeat(5_000));
    expect(Array.from(excerpt)).toHaveLength(COMMENT_EXCERPT_MAX);
    expect(excerpt.endsWith('…')).toBe(true);
  });

  it('keeps a body of exactly the limit untouched', () => {
    const body = 'y'.repeat(COMMENT_EXCERPT_MAX);
    expect(commentExcerpt(body)).toBe(body);
  });

  it('never splits a surrogate pair', () => {
    const excerpt = commentExcerpt('😀'.repeat(200));
    expect(Array.from(excerpt)).toHaveLength(COMMENT_EXCERPT_MAX);
    expect(excerpt).toBe(`${'😀'.repeat(COMMENT_EXCERPT_MAX - 1)}…`);
  });
});

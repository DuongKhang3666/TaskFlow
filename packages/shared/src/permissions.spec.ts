import type { Role } from './constants.js';
import {
  ACTIONS,
  type Action,
  can,
  canEditComment,
  canWithOwnership,
  OWNERSHIP_ACTIONS,
} from './permissions.js';

/** Spec 3.2, one row per action: [OWNER, ADMIN, MEMBER]. ✅ = yes, ❌ = no, 🟡 = own. */
const EXPECTED: Record<Action, [string, string, string]> = {
  'workspace:read': ['yes', 'yes', 'yes'],
  'workspace:update': ['yes', 'yes', 'no'],
  'workspace:delete': ['yes', 'no', 'no'],
  'workspace:transfer': ['yes', 'no', 'no'],
  'invitation:create_member': ['yes', 'yes', 'no'],
  'invitation:create_admin': ['yes', 'no', 'no'],
  'invitation:manage': ['yes', 'yes', 'no'],
  'member:change_role': ['yes', 'no', 'no'],
  'member:remove_member': ['yes', 'yes', 'no'],
  'member:remove_admin': ['yes', 'no', 'no'],
  'member:leave': ['no', 'yes', 'yes'],
  'board:read': ['yes', 'yes', 'yes'],
  'board:create': ['yes', 'yes', 'yes'],
  'board:update': ['yes', 'yes', 'own'],
  'board:delete': ['yes', 'yes', 'no'],
  'list:write': ['yes', 'yes', 'yes'],
  'list:delete': ['yes', 'yes', 'no'],
  'card:write': ['yes', 'yes', 'yes'],
  'card:delete': ['yes', 'yes', 'own'],
  'label:write': ['yes', 'yes', 'yes'],
  'label:delete': ['yes', 'yes', 'no'],
  'comment:write': ['yes', 'yes', 'yes'],
  'comment:delete': ['yes', 'yes', 'own'],
  'attachment:write': ['yes', 'yes', 'yes'],
  'attachment:delete': ['yes', 'yes', 'own'],
};

const ROLES_IN_ORDER: Role[] = ['OWNER', 'ADMIN', 'MEMBER'];

const cells = ACTIONS.flatMap((action) =>
  ROLES_IN_ORDER.map((role, index) => ({ action, role, grant: EXPECTED[action][index] })),
);

describe('permission matrix (spec 3.2)', () => {
  it('covers every action', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...ACTIONS].sort());
  });

  it.each(cells)('$role / $action = $grant', ({ action, role, grant }) => {
    expect(can(role, action)).toBe(grant === 'yes');
    expect(canWithOwnership(role, action, false)).toBe(grant === 'yes');
    expect(canWithOwnership(role, action, true)).toBe(grant === 'yes' || grant === 'own');
  });

  it('lists exactly the ownership actions', () => {
    expect([...OWNERSHIP_ACTIONS].sort()).toEqual(
      ['attachment:delete', 'board:update', 'card:delete', 'comment:delete'].sort(),
    );
  });

  it('lets only the author edit a comment', () => {
    expect(canEditComment(true)).toBe(true);
    expect(canEditComment(false)).toBe(false);
  });
});

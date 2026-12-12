import type { Role } from './constants.js';

/** Action keys of the permission matrix (spec 3.2). */
export const ACTIONS = [
  'workspace:read',
  'workspace:update',
  'workspace:delete',
  'workspace:transfer',
  'invitation:create_member',
  'invitation:create_admin',
  'invitation:manage',
  'member:change_role',
  'member:remove_member',
  'member:remove_admin',
  'member:leave',
  'board:read',
  'board:create',
  'board:update',
  'board:delete',
  'list:write',
  'list:delete',
  'card:write',
  'card:delete',
  'label:write',
  'label:delete',
  'comment:write',
  'comment:delete',
  'attachment:write',
  'attachment:delete',
] as const;
export type Action = (typeof ACTIONS)[number];

/**
 * 'yes' = allowed, 'no' = 403, 'own' = allowed only for the owner of the resource
 * (creator / author / uploader). Non-members never reach this table: they get 404 first.
 */
type Grant = 'yes' | 'no' | 'own';

const MATRIX: Record<Action, Record<Role, Grant>> = {
  'workspace:read': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'yes' },
  'workspace:update': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'no' },
  'workspace:delete': { OWNER: 'yes', ADMIN: 'no', MEMBER: 'no' },
  'workspace:transfer': { OWNER: 'yes', ADMIN: 'no', MEMBER: 'no' },
  'invitation:create_member': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'no' },
  'invitation:create_admin': { OWNER: 'yes', ADMIN: 'no', MEMBER: 'no' },
  'invitation:manage': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'no' },
  'member:change_role': { OWNER: 'yes', ADMIN: 'no', MEMBER: 'no' },
  'member:remove_member': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'no' },
  'member:remove_admin': { OWNER: 'yes', ADMIN: 'no', MEMBER: 'no' },
  // The owner cannot leave: the service answers 409 OWNER_CANNOT_LEAVE instead of 403.
  'member:leave': { OWNER: 'no', ADMIN: 'yes', MEMBER: 'yes' },
  'board:read': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'yes' },
  'board:create': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'yes' },
  'board:update': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'own' },
  'board:delete': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'no' },
  'list:write': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'yes' },
  'list:delete': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'no' },
  'card:write': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'yes' },
  'card:delete': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'own' },
  'label:write': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'yes' },
  'label:delete': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'no' },
  'comment:write': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'yes' },
  'comment:delete': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'own' },
  'attachment:write': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'yes' },
  'attachment:delete': { OWNER: 'yes', ADMIN: 'yes', MEMBER: 'own' },
};

/** Actions whose matrix contains at least one ownership cell (🟡). */
export const OWNERSHIP_ACTIONS = ACTIONS.filter((action) =>
  Object.values(MATRIX[action]).includes('own'),
);

/** True when `role` may perform `action` without any ownership condition. */
export function can(role: Role, action: Action): boolean {
  return MATRIX[action][role] === 'yes';
}

/** Like `can`, but 🟡 cells are allowed when `isOwner` is true. */
export function canWithOwnership(role: Role, action: Action, isOwner: boolean): boolean {
  const grant = MATRIX[action][role];
  return grant === 'yes' || (grant === 'own' && isOwner);
}

/**
 * Editing a comment is author-only for every role (matrix row 25), so it has no action key.
 * Kept here so api and web share the rule.
 */
export function canEditComment(isAuthor: boolean): boolean {
  return isAuthor;
}

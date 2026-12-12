import { z } from 'zod';
import { INVITABLE_ROLES } from '../constants.js';

/** OWNER can only be granted through transfer-ownership. */
export const updateMemberRoleSchema = z.object({ role: z.enum(INVITABLE_ROLES) });
export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;

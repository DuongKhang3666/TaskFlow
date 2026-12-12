import { z } from 'zod';
import { LIMITS } from '../constants.js';
import { optionalTextSchema, titleSchema, uuidSchema } from './common.js';

export const createWorkspaceSchema = z.object({
  name: titleSchema(LIMITS.workspaceName),
  description: optionalTextSchema(LIMITS.workspaceDescription).optional(),
});
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

export const updateWorkspaceSchema = z.object({
  name: titleSchema(LIMITS.workspaceName).optional(),
  description: optionalTextSchema(LIMITS.workspaceDescription).optional(),
});
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;

export const transferOwnershipSchema = z.object({ userId: uuidSchema });
export type TransferOwnershipInput = z.infer<typeof transferOwnershipSchema>;

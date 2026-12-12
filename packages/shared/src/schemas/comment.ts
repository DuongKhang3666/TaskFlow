import { z } from 'zod';
import { LIMITS } from '../constants.js';
import { uuidSchema } from './common.js';

/** Outer whitespace is trimmed, inner line breaks are kept. */
export const commentBodySchema = z.string().trim().min(1).max(LIMITS.commentBody);

export const createCommentSchema = z.object({
  id: uuidSchema.optional(),
  body: commentBodySchema,
});
export type CreateCommentInput = z.infer<typeof createCommentSchema>;

export const updateCommentSchema = z.object({ body: commentBodySchema });
export type UpdateCommentInput = z.infer<typeof updateCommentSchema>;

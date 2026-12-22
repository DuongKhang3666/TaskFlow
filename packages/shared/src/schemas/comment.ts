import { z } from 'zod';
import { LIMITS } from '../constants.js';
import { uuidSchema } from './common.js';

/** Outer whitespace is trimmed, inner line breaks are kept. */
export const commentBodySchema = z.string().trim().min(1).max(LIMITS.commentBody);

/**
 * Members mentioned in the body; duplicates are dropped. Every newly mentioned id must be a
 * workspace member (`422 TARGET_NOT_MEMBER`); someone mentioned before may have left since.
 * On update a missing value keeps the current mentions.
 */
export const mentionedUserIdsSchema = z.array(uuidSchema).max(LIMITS.commentMentions);

export const createCommentSchema = z.object({
  id: uuidSchema.optional(),
  body: commentBodySchema,
  mentionedUserIds: mentionedUserIdsSchema.optional(),
});
export type CreateCommentInput = z.infer<typeof createCommentSchema>;

export const updateCommentSchema = z.object({
  body: commentBodySchema,
  mentionedUserIds: mentionedUserIdsSchema.optional(),
});
export type UpdateCommentInput = z.infer<typeof updateCommentSchema>;

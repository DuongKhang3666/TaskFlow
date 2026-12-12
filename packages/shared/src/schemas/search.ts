import { z } from 'zod';
import { DUE_FILTERS, LIMITS } from '../constants.js';
import { paginationQuerySchema, queryBooleanSchema, uuidSchema } from './common.js';

export const dueFilterSchema = z.enum(DUE_FILTERS);

export const searchCardsQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(LIMITS.searchQueryMin).max(LIMITS.searchQueryMax).optional(),
  boardId: uuidSchema.optional(),
  /** A member id, or `me` for the current user. */
  assigneeId: z.union([uuidSchema, z.literal('me')]).optional(),
  labelId: uuidSchema.optional(),
  due: dueFilterSchema.optional(),
  completed: queryBooleanSchema.optional(),
});
export type SearchCardsQuery = z.infer<typeof searchCardsQuerySchema>;

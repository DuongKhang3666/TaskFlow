import { z } from 'zod';
import { LIMITS } from '../constants.js';
import { titleSchema, uuidSchema } from './common.js';

export const createCardSchema = z.object({
  id: uuidSchema.optional(),
  title: titleSchema(LIMITS.cardTitle),
});
export type CreateCardInput = z.infer<typeof createCardSchema>;

export const updateCardSchema = z.object({
  title: titleSchema(LIMITS.cardTitle).optional(),
  /** Plain text; `null` or an empty string clears it. */
  description: z
    .string()
    .max(LIMITS.cardDescription)
    .nullable()
    .transform((value) => (value === null || value.trim() === '' ? null : value))
    .optional(),
  dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
  completed: z.boolean().optional(),
});
export type UpdateCardInput = z.infer<typeof updateCardSchema>;

/** `afterCardId = null` drops the card at the top of `listId`. */
export const moveCardSchema = z.object({
  listId: uuidSchema,
  afterCardId: uuidSchema.nullable(),
});
export type MoveCardInput = z.infer<typeof moveCardSchema>;

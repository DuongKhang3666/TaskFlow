import { z } from 'zod';
import { BOARD_COLORS, LIMITS } from '../constants.js';
import { titleSchema } from './common.js';

export const boardColorSchema = z.enum(BOARD_COLORS);

export const createBoardSchema = z.object({
  title: titleSchema(LIMITS.boardTitle),
  color: boardColorSchema.optional(),
});
export type CreateBoardInput = z.infer<typeof createBoardSchema>;

export const updateBoardSchema = z.object({
  title: titleSchema(LIMITS.boardTitle).optional(),
  color: boardColorSchema.optional(),
});
export type UpdateBoardInput = z.infer<typeof updateBoardSchema>;

import { z } from 'zod';
import { LABEL_COLORS, LIMITS } from '../constants.js';

export const labelColorSchema = z.enum(LABEL_COLORS);

/** A label may have only a color (empty name). */
export const labelNameSchema = z.string().trim().max(LIMITS.labelName);

export const createLabelSchema = z.object({
  name: labelNameSchema.default(''),
  color: labelColorSchema,
});
export type CreateLabelInput = z.infer<typeof createLabelSchema>;

export const updateLabelSchema = z.object({
  name: labelNameSchema.optional(),
  color: labelColorSchema.optional(),
});
export type UpdateLabelInput = z.infer<typeof updateLabelSchema>;

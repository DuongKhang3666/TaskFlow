import { z } from 'zod';
import { LIMITS, LOCALES } from '../constants.js';
import { emailSchema } from './common.js';

export const localeSchema = z.enum(LOCALES);

export const userNameSchema = z.string().trim().min(1).max(LIMITS.userName);

/** 8-128 characters with at least one letter and one digit (US-AUTH-01). */
export const passwordSchema = z
  .string()
  .min(LIMITS.passwordMin)
  .max(LIMITS.passwordMax)
  .regex(/\p{L}/u, { message: 'Password must contain at least one letter' })
  .regex(/\d/, { message: 'Password must contain at least one digit' });

export const registerSchema = z.object({
  name: userNameSchema,
  email: emailSchema,
  password: passwordSchema,
  locale: localeSchema.optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

/** Login never reveals the password policy: any non-empty password is accepted for checking. */
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(LIMITS.passwordMax),
});
export type LoginInput = z.infer<typeof loginSchema>;

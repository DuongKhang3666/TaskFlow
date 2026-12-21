import { DEFAULT_LOCALE, type Locale, LOCALES, type UserDto } from '@taskflow/shared';
import type { OAuthAccount, User } from '../generated/prisma/client';

/** Prisma `include` that loads what `toUserDto` needs. */
export const USER_DTO_INCLUDE = { oauthAccounts: { select: { provider: true } } } as const;

export type UserWithAccounts = User & { oauthAccounts: Pick<OAuthAccount, 'provider'>[] };

function toLocale(value: string): Locale {
  return (LOCALES as readonly string[]).includes(value) ? (value as Locale) : DEFAULT_LOCALE;
}

/** Spec 8.2 `UserDto`. Never exposes the password hash, only whether one exists. */
export function toUserDto(user: UserWithAccounts): UserDto {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    locale: toLocale(user.locale),
    hasPassword: user.passwordHash !== null,
    googleLinked: user.oauthAccounts.some((account) => account.provider === 'GOOGLE'),
    emailNotifications: user.emailNotifications,
    createdAt: user.createdAt.toISOString(),
  };
}

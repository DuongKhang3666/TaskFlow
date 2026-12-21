import { ErrorCode } from '@taskflow/shared';
import { AppError } from '../common/errors/app-error';
import type { PrismaService } from '../prisma/prisma.service';
import { toUserDto, type UserWithAccounts } from './user.mapper';
import { UsersService } from './users.service';

const NOW = new Date('2026-12-12T08:00:00.000Z');

function makeUser(overrides: Partial<UserWithAccounts> = {}): UserWithAccounts {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'an@example.com',
    name: 'An',
    passwordHash: 'scrypt$16384$8$1$c2FsdA==$aGFzaA==',
    avatarUrl: null,
    locale: 'en',
    emailVerifiedAt: null,
    emailNotifications: true,
    createdAt: NOW,
    updatedAt: NOW,
    oauthAccounts: [],
    ...overrides,
  };
}

describe('toUserDto', () => {
  it('maps a password user without leaking the hash', () => {
    const dto = toUserDto(makeUser());
    expect(dto).toEqual({
      id: '00000000-0000-4000-8000-000000000001',
      email: 'an@example.com',
      name: 'An',
      avatarUrl: null,
      locale: 'en',
      hasPassword: true,
      googleLinked: false,
      emailNotifications: true,
      createdAt: '2026-12-12T08:00:00.000Z',
    });
    expect(JSON.stringify(dto)).not.toContain('scrypt');
  });

  it('maps a Google-only user', () => {
    const dto = toUserDto(
      makeUser({ passwordHash: null, oauthAccounts: [{ provider: 'GOOGLE' }], locale: 'vi' }),
    );
    expect(dto).toMatchObject({ hasPassword: false, googleLinked: true, locale: 'vi' });
  });

  it('falls back to the default locale for an unknown stored value', () => {
    expect(toUserDto(makeUser({ locale: 'fr' })).locale).toBe('vi');
  });
});

describe('UsersService', () => {
  function setup() {
    const user = {
      findUnique: jest.fn().mockResolvedValue(makeUser()),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const service = new UsersService({ user } as unknown as PrismaService);
    return { service, user };
  }

  it('getMe returns the UserDto of the token subject', async () => {
    const { service, user } = setup();
    await expect(service.getMe('u1')).resolves.toMatchObject({ email: 'an@example.com' });
    expect(user.findUnique.mock.calls[0][0].where).toEqual({ id: 'u1' });
  });

  it('getMe answers 401 when the account no longer exists', async () => {
    const { service, user } = setup();
    user.findUnique.mockResolvedValue(null);
    const error = await service.getMe('u1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(ErrorCode.UNAUTHORIZED);
  });

  it('updateMe only writes the provided fields', async () => {
    const { service, user } = setup();
    await service.updateMe('u1', { locale: 'vi' });
    expect(user.updateMany).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { locale: 'vi' } });
  });

  it('updateMe with an empty body does not write', async () => {
    const { service, user } = setup();
    await service.updateMe('u1', {});
    expect(user.updateMany).not.toHaveBeenCalled();
  });
});

import type { MemberDto } from '@taskflow/shared';
import {
  sortMembers,
  toAttachmentRef,
  toInvitableRole,
  toInvitationDto,
  toMemberDto,
  toWorkspaceDto,
  toWorkspaceSnapshot,
} from './workspace.mappers';

const AT = new Date('2026-12-12T08:30:00.000Z');

function member(id: string, name: string, role: MemberDto['role']): MemberDto {
  return {
    user: { id, name, avatarUrl: null, email: `${id}@x.co` },
    role,
    joinedAt: AT.toISOString(),
  };
}

describe('sortMembers', () => {
  it('orders OWNER, ADMIN, MEMBER, then by name ignoring case, then by id', () => {
    const sorted = sortMembers([
      member('9', 'zed', 'MEMBER'),
      member('2', 'Amy', 'MEMBER'),
      member('1', 'amy', 'MEMBER'),
      member('3', 'Bea', 'ADMIN'),
      member('4', 'Cal', 'OWNER'),
      member('5', 'adm', 'ADMIN'),
    ]);
    expect(sorted.map((m) => `${m.role}:${m.user.name}:${m.user.id}`)).toEqual([
      'OWNER:Cal:4',
      'ADMIN:adm:5',
      'ADMIN:Bea:3',
      'MEMBER:amy:1',
      'MEMBER:Amy:2',
      'MEMBER:zed:9',
    ]);
  });

  it('does not mutate its input', () => {
    const input = [member('2', 'b', 'MEMBER'), member('1', 'a', 'OWNER')];
    sortMembers(input);
    expect(input.map((m) => m.user.id)).toEqual(['2', '1']);
  });
});

describe('DTO mappers', () => {
  it('toWorkspaceDto serialises dates as ISO strings and exposes the member count', () => {
    expect(
      toWorkspaceDto(
        {
          id: 'w',
          name: 'N',
          description: null,
          createdAt: AT,
          updatedAt: AT,
          _count: { members: 2 },
        },
        'ADMIN',
      ),
    ).toEqual({
      id: 'w',
      name: 'N',
      description: null,
      myRole: 'ADMIN',
      memberCount: 2,
      createdAt: '2026-12-12T08:30:00.000Z',
      updatedAt: '2026-12-12T08:30:00.000Z',
    });
  });

  it('toWorkspaceSnapshot leaves out role and counts', () => {
    expect(
      toWorkspaceSnapshot({ id: 'w', name: 'N', description: 'd', createdAt: AT, updatedAt: AT }),
    ).toEqual({
      id: 'w',
      name: 'N',
      description: 'd',
      createdAt: AT.toISOString(),
      updatedAt: AT.toISOString(),
    });
  });

  it('toMemberDto includes the e-mail (member list is workspace-internal)', () => {
    expect(
      toMemberDto({
        role: 'MEMBER',
        joinedAt: AT,
        user: { id: 'u', name: 'U', avatarUrl: 'http://a', email: 'u@x.co' },
      }),
    ).toEqual({
      user: { id: 'u', name: 'U', avatarUrl: 'http://a', email: 'u@x.co' },
      role: 'MEMBER',
      joinedAt: AT.toISOString(),
    });
  });

  it('toInvitationDto maps the inviter and never exposes the token hash', () => {
    const dto = toInvitationDto({
      id: 'i',
      workspaceId: 'w',
      email: 'a@x.co',
      role: 'ADMIN',
      status: 'PENDING',
      expiresAt: AT,
      createdAt: AT,
      invitedBy: { id: 'u', name: 'U', avatarUrl: null },
    });
    expect(dto).toEqual({
      id: 'i',
      workspaceId: 'w',
      email: 'a@x.co',
      role: 'ADMIN',
      status: 'PENDING',
      expiresAt: AT.toISOString(),
      createdAt: AT.toISOString(),
      invitedBy: { id: 'u', name: 'U', avatarUrl: null },
    });
    expect(
      toInvitationDto({ ...dto, expiresAt: AT, createdAt: AT, invitedBy: null }).invitedBy,
    ).toBeNull();
  });
});

describe('toInvitableRole', () => {
  it('accepts ADMIN and MEMBER', () => {
    expect(toInvitableRole('ADMIN')).toBe('ADMIN');
    expect(toInvitableRole('MEMBER')).toBe('MEMBER');
  });

  it('refuses OWNER (an invitation can never grant it)', () => {
    expect(() => toInvitableRole('OWNER')).toThrow('non-invitable role');
  });
});

describe('toAttachmentRef', () => {
  it.each(['image', 'video', 'raw'])('keeps the %s resource type', (resourceType) => {
    expect(toAttachmentRef({ publicId: 'p', resourceType })).toEqual({
      publicId: 'p',
      resourceType,
    });
  });

  it('falls back to raw for anything unknown', () => {
    expect(toAttachmentRef({ publicId: 'p', resourceType: 'audio' })).toEqual({
      publicId: 'p',
      resourceType: 'raw',
    });
  });
});

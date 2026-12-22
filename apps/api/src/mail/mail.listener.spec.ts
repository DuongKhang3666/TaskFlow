import { Logger } from '@nestjs/common';
import type { NotificationDto, NotificationType } from '@taskflow/shared';
import type { AppConfig } from '../config/app-config';
import type { DomainEventPayloads } from '../events/domain-events';
import type { PrismaService } from '../prisma/prisma.service';
import { MAIL_LIMITS, MailListener } from './mail.listener';
import type { MailMessage, MailTransport } from './mail.transport';

const AT = '2026-12-22T08:30:00.000Z';
const INVITE_URL = 'http://localhost:5173/invite/secret-token';
const ADDRESS = 'binh@example.test';

const invitationEvent: DomainEventPayloads['invitation.created'] = {
  eventId: 'event-1',
  actorId: 'actor',
  clientMutationId: null,
  workspaceId: 'w1',
  boardId: null,
  occurredAt: AT,
  invitation: {
    id: 'i1',
    workspaceId: 'w1',
    email: ADDRESS,
    role: 'MEMBER',
    status: 'PENDING',
    expiresAt: AT,
    createdAt: AT,
    invitedBy: { id: 'actor', name: 'An', avatarUrl: null },
  },
  workspaceName: 'Acme',
  inviterName: 'An',
  role: 'MEMBER',
  inviteUrl: INVITE_URL,
};

function notificationEvent(
  type: NotificationType,
  overrides: Partial<NotificationDto> = {},
): DomainEventPayloads['notification.created'] {
  return {
    eventId: 'event-2',
    actorId: 'actor',
    clientMutationId: null,
    workspaceId: 'w1',
    boardId: 'b1',
    occurredAt: AT,
    recipientId: 'binh',
    notification: {
      id: 'n1',
      type,
      actor: { id: 'actor', name: 'An', avatarUrl: null },
      workspaceId: 'w1',
      boardId: 'b1',
      cardId: 'c1',
      data: { cardTitle: 'Login page', boardTitle: 'Sprint 12' },
      readAt: null,
      createdAt: AT,
      ...overrides,
    },
  };
}

function setup({ enabled = true } = {}) {
  const sent: MailMessage[] = [];
  const transport = {
    enabled,
    send: jest.fn((message: MailMessage) => {
      sent.push(message);
      return Promise.resolve();
    }),
    close: jest.fn(),
  };
  const prisma = { user: { findUnique: jest.fn(), findFirst: jest.fn() } };
  prisma.user.findUnique.mockResolvedValue(null);
  prisma.user.findFirst.mockResolvedValue({ email: ADDRESS, locale: 'en' });
  const listener = new MailListener(
    prisma as unknown as PrismaService,
    transport as unknown as MailTransport,
    { env: { WEB_URL: 'http://localhost:5173/' } } as AppConfig,
  );
  return { listener, transport, prisma, sent };
}

describe('MailListener: invitation.created', () => {
  /** `findUnique` by e-mail is the invitee, by id the inviter. */
  function locales(prisma: ReturnType<typeof setup>['prisma'], invitee: string | null) {
    prisma.user.findUnique.mockImplementation(({ where }: { where: { email?: string } }) => {
      const locale = where.email === undefined ? 'en' : invitee;
      return Promise.resolve(locale === null ? null : { locale });
    });
  }

  it('mails the invite link to the invited address, in the language of an existing account', async () => {
    const { listener, prisma, sent } = setup();
    locales(prisma, 'vi');
    await listener.onInvitationCreated(invitationEvent);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: ADDRESS,
      subject: 'An mời bạn tham gia workspace "Acme" trên TaskFlow',
    });
    expect(sent[0]?.text).toContain(INVITE_URL);
    expect(sent[0]?.html).toContain(INVITE_URL);
  });

  it('uses the language of the inviter when the address has no account', async () => {
    const { listener, prisma, sent } = setup();
    locales(prisma, null);
    await listener.onInvitationCreated(invitationEvent);
    expect(sent[0]?.subject).toBe('An invited you to the workspace "Acme" on TaskFlow');
  });
});

describe('MailListener: notification.created', () => {
  it.each(['CARD_ASSIGNED', 'MENTIONED', 'CARD_DUE_SOON'] as const)(
    '%s is mailed with a link to the card',
    async (type) => {
      const { listener, prisma, sent } = setup();
      await listener.onNotificationCreated(notificationEvent(type));
      expect(sent).toHaveLength(1);
      expect(sent[0]?.to).toBe(ADDRESS);
      expect(sent[0]?.text).toContain('http://localhost:5173/b/b1/c/c1');
      expect(prisma.user.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'binh',
            emailNotifications: true,
            memberships: { some: { workspaceId: 'w1' } },
          },
        }),
      );
    },
  );

  it.each(['COMMENT_ADDED', 'WORKSPACE_INVITED'] as const)('%s is not mailed', async (type) => {
    const { listener, prisma, sent } = setup();
    await listener.onNotificationCreated(notificationEvent(type));
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it('sends nothing to someone who opted out or left the workspace', async () => {
    const { listener, prisma, sent } = setup();
    prisma.user.findFirst.mockResolvedValue(null);
    await listener.onNotificationCreated(notificationEvent('MENTIONED'));
    expect(sent).toEqual([]);
  });
});

describe('MailListener: switched off, failures, shutdown', () => {
  it('does nothing at all with MAIL_ENABLED=false', async () => {
    const { listener, transport, prisma } = setup({ enabled: false });
    await listener.onInvitationCreated(invitationEvent);
    await listener.onNotificationCreated(notificationEvent('MENTIONED'));
    expect(transport.send).not.toHaveBeenCalled();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('logs a failure without address, link or server message, and never rejects', async () => {
    const { listener, transport } = setup();
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    transport.send.mockRejectedValue(
      Object.assign(new Error(`550 <${ADDRESS}> rejected`), {
        code: 'EENVELOPE',
        responseCode: 550,
      }),
    );
    await expect(listener.onInvitationCreated(invitationEvent)).resolves.toBeUndefined();
    expect(error.mock.calls).toEqual([
      ['Mail failed kind=INVITATION eventId=event-1 error=Error code=EENVELOPE responseCode=550'],
    ]);
    error.mockRestore();
  });

  it('drops new mails when too many are waiting', async () => {
    const { listener, transport } = setup();
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    let release: () => void = () => undefined;
    const stuck = new Promise<void>((resolve) => (release = resolve));
    transport.send.mockReturnValue(stuck);
    const waiting = Array.from({ length: MAIL_LIMITS.maxInFlight }, () =>
      listener.onNotificationCreated(notificationEvent('MENTIONED')),
    );
    await listener.onNotificationCreated(notificationEvent('MENTIONED'));
    release();
    await Promise.all(waiting);
    expect(transport.send).toHaveBeenCalledTimes(MAIL_LIMITS.maxInFlight);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it('shutdown waits for a mail being sent, but not forever, then closes the pool', async () => {
    jest.useFakeTimers();
    const { listener, transport } = setup();
    transport.send.mockReturnValue(new Promise(() => undefined));
    void listener.onNotificationCreated(notificationEvent('MENTIONED'));
    const closed = listener.onApplicationShutdown();
    await jest.advanceTimersByTimeAsync(MAIL_LIMITS.shutdownGraceMs - 1);
    expect(transport.close).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    await closed;
    expect(transport.close).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });
});

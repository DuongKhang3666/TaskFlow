import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { AppConfig } from '../config/app-config';
import { DOMAIN_EVENTS, type DomainEventPayloads } from '../events/domain-events';
import { PrismaService } from '../prisma/prisma.service';
import {
  MAILED_NOTIFICATIONS,
  type MailedNotification,
  renderInvitationMail,
  renderNotificationMail,
  toLocale,
} from './mail.templates';
import { type MailMessage, MailTransport } from './mail.transport';

/** Listener options required by spec 6.3: never blocks nor breaks the HTTP response. */
const LISTENER = { async: true, promisify: true } as const;

export const MAIL_LIMITS = {
  /** Mails being prepared or sent; above it new ones are dropped (the SMTP server is stuck). */
  maxInFlight: 1_000,
  /** How long a shutdown waits for them. */
  shutdownGraceMs: 3_000,
} as const;

/**
 * Optional mails (US-MAIL-01), inactive unless `MAIL_ENABLED=true`:
 * - `invitation.created` -> always, to the invited address, with the invite link;
 * - `notification.created` of type CARD_ASSIGNED / MENTIONED / CARD_DUE_SOON -> when the recipient
 *   keeps `emailNotifications` on and is still a member of the workspace.
 *
 * The in-app notification is the source of truth, a mail is best effort: sent once, not retried,
 * and a failure is only logged. Logs name the event, never the address, the link or the message
 * (SMTP error messages repeat the address, so only their code is logged).
 */
@Injectable()
export class MailListener implements OnApplicationShutdown {
  private readonly logger = new Logger(MailListener.name);
  private readonly webUrl: string;
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly transport: MailTransport,
    config: AppConfig,
  ) {
    this.webUrl = config.env.WEB_URL.replace(/\/+$/, '');
  }

  @OnEvent(DOMAIN_EVENTS.INVITATION_CREATED, LISTENER)
  onInvitationCreated(event: DomainEventPayloads['invitation.created']): Promise<void> {
    return this.deliver('INVITATION', event.eventId, () => this.invitationMail(event));
  }

  @OnEvent(DOMAIN_EVENTS.NOTIFICATION_CREATED, LISTENER)
  onNotificationCreated(event: DomainEventPayloads['notification.created']): Promise<void> {
    const type = MAILED_NOTIFICATIONS.find((mailed) => mailed === event.notification.type);
    if (type === undefined) {
      return Promise.resolve();
    }
    return this.deliver(type, event.eventId, () => this.notificationMail(type, event));
  }

  /** Runs after the HTTP server closed: gives the last mails a moment, then drops the pool. */
  async onApplicationShutdown(): Promise<void> {
    if (this.inFlight.size > 0) {
      let timer: NodeJS.Timeout | undefined;
      const grace = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, MAIL_LIMITS.shutdownGraceMs);
      });
      await Promise.race([Promise.all(this.inFlight), grace]);
      clearTimeout(timer);
    }
    this.transport.close();
  }

  /** In the invitee's language when they have an account, otherwise in the inviter's. */
  private async invitationMail(
    event: DomainEventPayloads['invitation.created'],
  ): Promise<MailMessage> {
    const to = event.invitation.email;
    const [invitee, inviter] = await Promise.all([
      this.prisma.user.findUnique({ where: { email: to }, select: { locale: true } }),
      event.actorId === null
        ? null
        : this.prisma.user.findUnique({ where: { id: event.actorId }, select: { locale: true } }),
    ]);
    const mail = renderInvitationMail(toLocale(invitee?.locale ?? inviter?.locale), {
      workspaceName: event.workspaceName,
      inviterName: event.inviterName,
      role: event.role,
      inviteUrl: event.inviteUrl,
      expiresAt: event.invitation.expiresAt,
    });
    return { to, ...mail };
  }

  /** null when the recipient opted out or is not a member (any more). */
  private async notificationMail(
    type: MailedNotification,
    { recipientId, notification }: DomainEventPayloads['notification.created'],
  ): Promise<MailMessage | null> {
    const { workspaceId, boardId, cardId, data } = notification;
    if (workspaceId === null) {
      return null;
    }
    const recipient = await this.prisma.user.findFirst({
      where: { id: recipientId, emailNotifications: true, memberships: { some: { workspaceId } } },
      select: { email: true, locale: true },
    });
    if (!recipient) {
      return null;
    }
    const mail = renderNotificationMail(toLocale(recipient.locale), {
      type,
      actorName: notification.actor?.name ?? null,
      cardTitle: textOf(data.cardTitle) ?? '',
      boardTitle: textOf(data.boardTitle) ?? '',
      commentExcerpt: textOf(data.commentExcerpt),
      dueAt: textOf(data.dueAt),
      cardUrl: boardId && cardId ? `${this.webUrl}/b/${boardId}/c/${cardId}` : this.webUrl,
      settingsUrl: `${this.webUrl}/account`,
    });
    return { to: recipient.email, ...mail };
  }

  /** Never rejects. */
  private deliver(
    kind: string,
    eventId: string,
    build: () => Promise<MailMessage | null>,
  ): Promise<void> {
    if (!this.transport.enabled) {
      return Promise.resolve();
    }
    if (this.inFlight.size >= MAIL_LIMITS.maxInFlight) {
      this.logger.error(`Mail dropped, too many waiting kind=${kind} eventId=${eventId}`);
      return Promise.resolve();
    }
    const task: Promise<void> = this.buildAndSend(build)
      .catch((error: unknown) => {
        this.logger.error(`Mail failed kind=${kind} eventId=${eventId} ${safeReason(error)}`);
      })
      .finally(() => this.inFlight.delete(task));
    this.inFlight.add(task);
    return task;
  }

  private async buildAndSend(build: () => Promise<MailMessage | null>): Promise<void> {
    const message = await build();
    if (message) {
      await this.transport.send(message);
    }
  }
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Class and codes of an SMTP or database error. Its message may hold the address: left out. */
function safeReason(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'error=unknown';
  }
  const { code, responseCode } = error as Error & { code?: unknown; responseCode?: unknown };
  return [
    `error=${error.name}`,
    ...(typeof code === 'string' ? [`code=${code}`] : []),
    ...(typeof responseCode === 'number' ? [`responseCode=${responseCode}`] : []),
  ].join(' ');
}

import { Logger } from '@nestjs/common';
import { MailTransport } from '../src/mail/mail.transport';
import {
  type Actor,
  apiCreateBoard,
  apiCreateCard,
  apiCreateList,
  createActor,
  createTestApp,
  createWorkspaceWithMembers,
  eventually,
  resetDb,
  settle,
  type SmtpSink,
  startSmtpSink,
  type TestApp,
  uniqueEmail,
  type WorkspaceFixture,
} from './helpers';

/** US-MAIL-01: the real nodemailer pool against an in-process SMTP server (helpers/smtp.ts). */
describe('mail (e2e)', () => {
  let t: TestApp;
  let smtp: SmtpSink;

  beforeAll(async () => {
    smtp = await startSmtpSink();
    t = await createTestApp({
      env: { MAIL_ENABLED: 'true', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port) },
    });
  });
  afterAll(async () => {
    await t.close();
    await smtp.close();
  });
  beforeEach(async () => {
    await resetDb(t.prisma);
    smtp.mails.length = 0;
    smtp.refuseRecipients = false;
  });

  async function mails(count: number) {
    await eventually(
      () => Promise.resolve(smtp.mails.length),
      (n) => n >= count,
    );
    await settle(100);
    expect(smtp.mails).toHaveLength(count);
    return smtp.mails;
  }

  async function fixture(): Promise<{
    fx: WorkspaceFixture;
    bob: Actor;
    boardId: string;
    cardId: string;
  }> {
    const fx = await createWorkspaceWithMembers(t, { admins: 0, members: 2 });
    await t.prisma.user.updateMany({ data: { locale: 'en' } });
    const board = await apiCreateBoard(t, fx.owner.token, fx.workspace.id, { title: 'Roadmap' });
    const list = await apiCreateList(t, fx.owner.token, board.id);
    const card = await apiCreateCard(t, fx.owner.token, list.id, { title: 'Ship <b>it</b>' });
    return { fx, bob: fx.members[0]!, boardId: board.id, cardId: card.id };
  }

  const invite = (fx: WorkspaceFixture, email: string) =>
    t
      .post(
        `/workspaces/${fx.workspace.id}/invitations`,
        { email, role: 'MEMBER' },
        { token: fx.owner.token },
      )
      .expect(201);

  const assign = (fx: WorkspaceFixture, cardId: string, userId: string) =>
    t.put(`/cards/${cardId}/assignees/${userId}`, undefined, { token: fx.owner.token }).expect(204);

  it('announces the feature in GET /config', async () => {
    const res = await t.get('/config').expect(200);
    expect(res.body).toMatchObject({ mailEnabled: true });
  });

  it('an invitation is mailed with the invite link, in the language of the inviter', async () => {
    const { fx } = await fixture();
    const email = uniqueEmail('invitee');
    const res = await invite(fx, email);
    const [mail] = await mails(1);
    expect(mail!.to).toEqual([email]);
    expect(mail!.subject).toBe('Owner invited you to the workspace "Acme" on TaskFlow');
    expect(mail!.headers).toContain('Auto-Submitted: auto-generated');
    expect(mail!.content).toContain((res.body as { inviteUrl: string }).inviteUrl);
  });

  it('an invited account gets it in its own language, even with notification mails off', async () => {
    const { fx } = await fixture();
    const invitee = await createActor(t, { locale: 'vi' });
    await t.prisma.user.update({
      where: { id: invitee.id },
      data: { emailNotifications: false },
    });
    await invite(fx, invitee.email);
    const [mail] = await mails(1);
    expect(mail!.to).toEqual([invitee.email]);
    expect(mail!.content).toContain('mời bạn tham gia workspace');
  });

  it('CARD_ASSIGNED: mails the assignee a link to the card, with user text escaped in HTML', async () => {
    const { fx, bob, boardId, cardId } = await fixture();
    await assign(fx, cardId, bob.id);
    const [mail] = await mails(1);
    expect(mail!.to).toEqual([bob.email]);
    expect(mail!.content).toContain(`http://localhost:5173/b/${boardId}/c/${cardId}`);
    expect(mail!.content).toContain('Ship &lt;b&gt;it&lt;/b&gt;');
  });

  it('MENTIONED is mailed, COMMENT_ADDED is not', async () => {
    const { fx, bob, cardId } = await fixture();
    const [, carol] = fx.members as [Actor, Actor];
    // The owner created the card and gets COMMENT_ADDED in the app; only the mention is mailed.
    await t
      .post(
        `/cards/${cardId}/comments`,
        { body: '@Member 1 have a look', mentionedUserIds: [bob.id] },
        { token: carol.token },
      )
      .expect(201);
    const [mail] = await mails(1);
    expect(mail!.to).toEqual([bob.email]);
    expect(mail!.content).toContain('@Member 1 have a look');
  });

  it('respects emailNotifications = false', async () => {
    const { fx, bob, cardId } = await fixture();
    await t.patch('/users/me', { emailNotifications: false }, { token: bob.token }).expect(200);
    await assign(fx, cardId, bob.id);
    await eventually(
      () => t.prisma.notification.count({ where: { userId: bob.id } }),
      (n) => n === 1,
    );
    await settle();
    expect(smtp.mails).toEqual([]);
  });

  it('a refused recipient or a failing server never affects the request; the log has no address or link', async () => {
    const { fx, bob, cardId } = await fixture();
    const logged: string[] = [];
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
    try {
      smtp.refuseRecipients = true;
      const email = uniqueEmail('refused');
      const res = await invite(fx, email);
      await eventually(
        () => Promise.resolve(logged.length),
        (n) => n >= 1,
      );
      expect(logged[0]).toMatch(/^Mail failed kind=INVITATION eventId=\S+ .*responseCode=550$/);

      const send = jest
        .spyOn(t.app.get(MailTransport), 'send')
        .mockRejectedValue(new Error(`cannot reach ${bob.email}`));
      await assign(fx, cardId, bob.id);
      await eventually(
        () => Promise.resolve(logged.length),
        (n) => n >= 2,
      );
      send.mockRestore();
      expect(logged[1]).toMatch(/^Mail failed kind=CARD_ASSIGNED/);
      const token = (res.body as { inviteUrl: string }).inviteUrl.split('/').at(-1)!;
      for (const line of logged) {
        expect(line).not.toContain('@');
        expect(line).not.toContain(token);
      }
    } finally {
      error.mockRestore();
    }
  });

  it('boots and serves requests when the SMTP server does not exist, and closes quickly', async () => {
    const gone = await startSmtpSink();
    await gone.close();
    const offline = await createTestApp({
      env: { MAIL_ENABLED: 'true', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(gone.port) },
    });
    const owner = await createActor(offline);
    const workspace = await offline
      .post('/workspaces', { name: 'Offline' }, { token: owner.token })
      .expect(201);
    await offline
      .post(
        `/workspaces/${(workspace.body as { id: string }).id}/invitations`,
        { email: uniqueEmail(), role: 'MEMBER' },
        { token: owner.token },
      )
      .expect(201);
    const startedAt = Date.now();
    await offline.close();
    expect(Date.now() - startedAt).toBeLessThan(5_000);
  });

  it('MAIL_ENABLED=false sends nothing', async () => {
    const off = await createTestApp({
      env: { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port) },
    });
    try {
      const { fx } = await fixture();
      await off
        .post(
          `/workspaces/${fx.workspace.id}/invitations`,
          { email: uniqueEmail(), role: 'MEMBER' },
          { token: fx.owner.token },
        )
        .expect(201);
      await settle();
      expect(smtp.mails).toEqual([]);
    } finally {
      await off.close();
    }
  });
});

import {
  escapeHtml,
  type NotificationMail,
  renderInvitationMail,
  renderNotificationMail,
  singleLine,
  toLocale,
} from './mail.templates';

const invitation = {
  workspaceName: 'Acme',
  inviterName: 'An',
  role: 'ADMIN',
  inviteUrl: 'http://localhost:5173/invite/tok-123',
  expiresAt: '2026-12-29T07:30:00.000Z',
} as const;

const notification: NotificationMail = {
  type: 'CARD_ASSIGNED',
  actorName: 'An',
  cardTitle: 'Login page',
  boardTitle: 'Sprint 12',
  commentExcerpt: null,
  dueAt: null,
  cardUrl: 'http://localhost:5173/b/b1/c/c1',
  settingsUrl: 'http://localhost:5173/account',
};

describe('renderInvitationMail', () => {
  it.each([
    ['vi', 'An mời bạn tham gia workspace "Acme" trên TaskFlow', 'Quản trị viên'],
    ['en', 'An invited you to the workspace "Acme" on TaskFlow', 'Admin'],
  ] as const)('%s: subject, role and the invite link in both bodies', (locale, subject, role) => {
    const mail = renderInvitationMail(locale, invitation);
    expect(mail.subject).toBe(subject);
    for (const body of [mail.text, mail.html]) {
      expect(body).toContain(invitation.inviteUrl);
      expect(body).toContain(role);
      expect(body).toContain('(UTC)');
    }
    expect(mail.html).toContain(`<html lang="${locale}">`);
    expect(mail.html).toContain('background:#0b63e5');
  });

  it('names nobody when the inviter is unknown', () => {
    expect(renderInvitationMail('en', { ...invitation, inviterName: null }).subject).toMatch(
      /^Someone invited you/,
    );
  });

  it('escapes user values in HTML and keeps the subject on one line', () => {
    const mail = renderInvitationMail('en', {
      ...invitation,
      workspaceName: '<img src=x onerror="alert(1)">',
      inviterName: "Eve\r\nBcc: victim@example.test\r\n\r\n<b>'hi'</b>",
    });
    expect(mail.html).not.toMatch(/<img|<b>/);
    expect(mail.html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    expect(mail.html).toContain('&#39;hi&#39;');
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.text.split('\n')[0]).toContain('Eve Bcc: victim@example.test');
  });

  it('does not expand placeholders written by a user', () => {
    const mail = renderInvitationMail('en', { ...invitation, inviterName: '{role} {workspace}' });
    expect(mail.subject).toBe('{role} {workspace} invited you to the workspace "Acme" on TaskFlow');
  });
});

describe('renderNotificationMail', () => {
  it.each([
    ['vi', 'CARD_ASSIGNED', 'An đã gán bạn vào card "Login page"'],
    ['en', 'CARD_ASSIGNED', 'An assigned you to the card "Login page"'],
    ['vi', 'MENTIONED', 'An đã nhắc đến bạn trong card "Login page"'],
    ['en', 'MENTIONED', 'An mentioned you on the card "Login page"'],
    ['vi', 'CARD_DUE_SOON', 'Card "Login page" sắp đến hạn'],
    ['en', 'CARD_DUE_SOON', 'The card "Login page" is due soon'],
  ] as const)('%s %s', (locale, type, subject) => {
    const mail = renderNotificationMail(locale, { ...notification, type });
    expect(mail.subject).toBe(subject);
    for (const body of [mail.text, mail.html]) {
      expect(body).toContain('Sprint 12');
      expect(body).toContain(notification.cardUrl);
      expect(body).toContain(notification.settingsUrl);
    }
  });

  it('shows the due date with its time zone and an escaped comment excerpt', () => {
    const due = renderNotificationMail('en', {
      ...notification,
      type: 'CARD_DUE_SOON',
      dueAt: '2026-12-24T09:15:00.000Z',
    });
    expect(due.text).toMatch(/Due: Dec 24, 2026.*9:15.*\(UTC\)/);

    const vi = renderNotificationMail('vi', {
      ...notification,
      type: 'CARD_DUE_SOON',
      dueAt: '2026-12-24T09:15:00.000Z',
    });
    for (const body of [due.html, vi.text, vi.html]) {
      expect(body).toMatch(/(Due|Hạn): .*\(UTC\)/);
    }

    const mention = renderNotificationMail('en', {
      ...notification,
      type: 'MENTIONED',
      commentExcerpt: '@Binh <script>alert(1)</script>',
    });
    expect(mention.html).toContain('@Binh &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(mention.html).not.toContain('<script>');
    expect(mention.text).toContain('"@Binh <script>alert(1)</script>"');
  });

  it('cuts a very long subject', () => {
    const mail = renderNotificationMail('en', { ...notification, cardTitle: '😀'.repeat(200) });
    expect(Array.from(mail.subject)).toHaveLength(150);
    expect(mail.subject.endsWith('…')).toBe(true);
  });
});

describe('helpers', () => {
  it('singleLine drops control characters, line separators and direction overrides', () => {
    expect(singleLine('  a\r\n\tb\u2028c\u0000d\u202Ee  f ')).toBe('a b c d e f');
    expect(singleLine('👩‍💻 ok')).toBe('👩‍💻 ok');
  });

  it('escapeHtml escapes the five special characters', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });

  it('toLocale falls back to the default locale', () => {
    expect([toLocale('en'), toLocale('vi'), toLocale('fr'), toLocale(null)]).toEqual([
      'en',
      'vi',
      'vi',
      'vi',
    ]);
  });
});

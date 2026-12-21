/**
 * Mail bodies (US-MAIL-01): pure functions, vi / en, text + HTML. Names and titles are written by
 * users, so every value goes through `singleLine` (no line breaks, hence no header or layout
 * injection) and, in HTML, through `escapeHtml`.
 */
import { DEFAULT_LOCALE, type InvitableRole, type Locale, LOCALES } from '@taskflow/shared';

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}

export interface InvitationMail {
  workspaceName: string;
  inviterName: string | null;
  role: InvitableRole;
  inviteUrl: string;
  /** ISO 8601. */
  expiresAt: string;
}

export const MAILED_NOTIFICATIONS = ['CARD_ASSIGNED', 'MENTIONED', 'CARD_DUE_SOON'] as const;
export type MailedNotification = (typeof MAILED_NOTIFICATIONS)[number];

export interface NotificationMail {
  type: MailedNotification;
  actorName: string | null;
  cardTitle: string;
  boardTitle: string;
  /** MENTIONED only. */
  commentExcerpt: string | null;
  /** CARD_DUE_SOON only, ISO 8601. */
  dueAt: string | null;
  cardUrl: string;
  /** Page where the recipient can turn these mails off. */
  settingsUrl: string;
}

/** Longest subject; a workspace name and a user name always fit. */
const SUBJECT_MAX = 150;

const MESSAGES = {
  vi: {
    someone: 'Ai đó',
    roles: { ADMIN: 'Quản trị viên', MEMBER: 'Thành viên' },
    invitation: {
      subject: '{actor} mời bạn tham gia workspace "{workspace}" trên TaskFlow',
      heading: '{actor} mời bạn tham gia workspace "{workspace}"',
      detail: 'Vai trò: {role}. Lời mời có hiệu lực đến {date}.',
      button: 'Xem lời mời',
      footer: 'Nếu bạn không biết người gửi, hãy bỏ qua email này.',
    },
    CARD_ASSIGNED: '{actor} đã gán bạn vào card "{card}"',
    MENTIONED: '{actor} đã nhắc đến bạn trong card "{card}"',
    CARD_DUE_SOON: 'Card "{card}" sắp đến hạn',
    board: 'Bảng: {board}',
    due: 'Hạn: {date}',
    button: 'Mở card',
    footer: 'Bạn nhận email này vì đang bật email thông báo.',
    settings: 'Thay đổi tuỳ chọn email',
  },
  en: {
    someone: 'Someone',
    roles: { ADMIN: 'Admin', MEMBER: 'Member' },
    invitation: {
      subject: '{actor} invited you to the workspace "{workspace}" on TaskFlow',
      heading: '{actor} invited you to join the workspace "{workspace}"',
      detail: 'Role: {role}. The invitation is valid until {date}.',
      button: 'View invitation',
      footer: 'If you do not know the sender, you can ignore this email.',
    },
    CARD_ASSIGNED: '{actor} assigned you to the card "{card}"',
    MENTIONED: '{actor} mentioned you on the card "{card}"',
    CARD_DUE_SOON: 'The card "{card}" is due soon',
    board: 'Board: {board}',
    due: 'Due: {date}',
    button: 'Open card',
    footer: 'You receive this email because notification emails are on.',
    settings: 'Change email preferences',
  },
} as const satisfies Record<Locale, unknown>;

/** `users.locale` is a plain string column. */
export function toLocale(value: string | null | undefined): Locale {
  return LOCALES.find((locale) => locale === value) ?? DEFAULT_LOCALE;
}

export function renderInvitationMail(locale: Locale, mail: InvitationMail): RenderedMail {
  const m = MESSAGES[locale];
  const values = {
    actor: mail.inviterName ?? m.someone,
    workspace: mail.workspaceName,
    role: m.roles[mail.role],
    date: formatDate(locale, mail.expiresAt),
  };
  return layout(locale, {
    subject: fill(m.invitation.subject, values),
    heading: fill(m.invitation.heading, values),
    details: [fill(m.invitation.detail, values)],
    quote: null,
    button: { label: m.invitation.button, url: mail.inviteUrl },
    footer: m.invitation.footer,
    footerLink: null,
  });
}

export function renderNotificationMail(locale: Locale, mail: NotificationMail): RenderedMail {
  const m = MESSAGES[locale];
  const heading = fill(m[mail.type], { actor: mail.actorName ?? m.someone, card: mail.cardTitle });
  const details = [fill(m.board, { board: mail.boardTitle })];
  if (mail.dueAt !== null) {
    details.push(fill(m.due, { date: formatDate(locale, mail.dueAt) }));
  }
  return layout(locale, {
    subject: heading,
    heading,
    details,
    quote: mail.commentExcerpt === null ? null : singleLine(mail.commentExcerpt),
    button: { label: m.button, url: mail.cardUrl },
    footer: m.footer,
    footerLink: { label: m.settings, url: mail.settingsUrl },
  });
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Drops line breaks, control characters and text-direction overrides. */
export function singleLine(value: string): string {
  return value
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]+/gu, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

/** Replaces `{name}` in one pass: a value that contains `{role}` is not expanded again. */
function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => singleLine(values[name] ?? ''));
}

/** The server does not know the recipient's time zone, so the zone is spelled out. */
function formatDate(locale: Locale, iso: string): string {
  const formatted = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(iso));
  return `${formatted} (UTC)`;
}

function truncate(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length <= max ? value : `${chars.slice(0, max - 1).join('')}…`;
}

interface MailContent {
  subject: string;
  heading: string;
  details: string[];
  quote: string | null;
  button: { label: string; url: string };
  footer: string;
  footerLink: { label: string; url: string } | null;
}

const FONT = "'Be Vietnam Pro',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** White page, one brand-blue button (design tokens of spec 6.5). Inline styles: mail clients. */
function layout(locale: Locale, content: MailContent): RenderedMail {
  const { heading, details, quote, button, footer, footerLink } = content;
  const link = footerLink
    ? ` <a href="${escapeHtml(footerLink.url)}" style="color:#0b5bd3">${escapeHtml(footerLink.label)}</a>`
    : '';
  const html = `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(content.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#ffffff;color:#1c1e24;font-family:${FONT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff">
<tr><td align="center" style="padding:32px 20px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;text-align:left">
<tr><td style="padding-bottom:28px;font-size:16px;font-weight:700;color:#0b63e5">TaskFlow</td></tr>
<tr><td style="padding-bottom:12px;font-size:20px;line-height:28px;font-weight:600">${escapeHtml(heading)}</td></tr>
${details
  .map(
    (line) =>
      `<tr><td style="padding-bottom:4px;font-size:15px;line-height:22px;color:#4b5162">${escapeHtml(line)}</td></tr>`,
  )
  .join('\n')}
${
  quote === null
    ? ''
    : `<tr><td style="padding-top:12px"><div style="padding:12px 16px;border-radius:8px;background:#f4f6fa;font-size:15px;line-height:22px">${escapeHtml(quote)}</div></td></tr>\n`
}<tr><td style="padding:24px 0 32px"><a href="${escapeHtml(button.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#0b63e5;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none">${escapeHtml(button.label)}</a></td></tr>
<tr><td style="padding-top:16px;border-top:1px solid #e1e4eb;font-size:13px;line-height:20px;color:#4b5162">${escapeHtml(footer)}${link}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
  const text = [
    heading,
    details.join('\n'),
    ...(quote === null ? [] : [`"${quote}"`]),
    `${button.label}: ${button.url}`,
    `--\n${footer}${footerLink ? `\n${footerLink.label}: ${footerLink.url}` : ''}`,
  ].join('\n\n');
  return { subject: truncate(content.subject, SUBJECT_MAX), text: `${text}\n`, html };
}

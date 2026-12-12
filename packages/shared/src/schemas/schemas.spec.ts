import { LIMITS } from '../constants.js';
import {
  createCardSchema,
  createInvitationSchema,
  createLabelSchema,
  createWorkspaceSchema,
  idParamSchema,
  isAllowedAttachment,
  loginSchema,
  moveCardSchema,
  notificationsQuerySchema,
  paginationQuerySchema,
  registerSchema,
  sanitizeFileName,
  searchCardsQuerySchema,
  updateCardSchema,
  updateMeSchema,
} from './index.js';

const UUID = '3f1c2b9e-8a4d-4c6e-9b1a-2d3e4f5a6b7c';

describe('auth schemas', () => {
  const valid = { name: 'An', email: '  An@Example.COM ', password: 'secret123' };

  it('normalises the e-mail', () => {
    expect(registerSchema.parse(valid).email).toBe('an@example.com');
  });

  it.each([
    ['too short', 'abc1234'],
    ['no digit', 'abcdefgh'],
    ['no letter', '12345678'],
    ['too long', `a1${'x'.repeat(LIMITS.passwordMax - 1)}`],
  ])('rejects a password that is %s', (_label, password) => {
    expect(registerSchema.safeParse({ ...valid, password }).success).toBe(false);
  });

  it('enforces the name length', () => {
    expect(registerSchema.safeParse({ ...valid, name: '   ' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...valid, name: 'x'.repeat(51) }).success).toBe(false);
  });

  it('rejects an invalid e-mail and an unknown locale', () => {
    expect(registerSchema.safeParse({ ...valid, email: 'not-an-email' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...valid, locale: 'fr' }).success).toBe(false);
    expect(updateMeSchema.safeParse({ locale: 'en' }).success).toBe(true);
  });

  it('does not apply the password policy on login', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
  });
});

describe('workspace schemas', () => {
  it('trims and limits the name, empty description becomes null', () => {
    const parsed = createWorkspaceSchema.parse({ name: '  Team  ', description: '  ' });
    expect(parsed).toEqual({ name: 'Team', description: null });
    expect(createWorkspaceSchema.safeParse({ name: 'x'.repeat(61) }).success).toBe(false);
  });

  it('blocks OWNER on invitations', () => {
    expect(createInvitationSchema.safeParse({ email: 'b@x.com', role: 'OWNER' }).success).toBe(
      false,
    );
    expect(createInvitationSchema.safeParse({ email: 'b@x.com', role: 'ADMIN' }).success).toBe(
      true,
    );
  });
});

describe('card schemas', () => {
  it('enforces title boundaries', () => {
    expect(createCardSchema.safeParse({ title: 'x'.repeat(200) }).success).toBe(true);
    expect(createCardSchema.safeParse({ title: 'x'.repeat(201) }).success).toBe(false);
    expect(createCardSchema.safeParse({ title: ' ' }).success).toBe(false);
  });

  it('validates client ids and move payloads', () => {
    expect(createCardSchema.safeParse({ id: 'nope', title: 'A' }).success).toBe(false);
    expect(moveCardSchema.safeParse({ listId: UUID, afterCardId: null }).success).toBe(true);
    expect(moveCardSchema.safeParse({ listId: UUID }).success).toBe(false);
  });

  it('accepts ISO due dates and clears an empty description', () => {
    const parsed = updateCardSchema.parse({ dueAt: '2026-12-12T08:30:00.000Z', description: '  ' });
    expect(parsed.description).toBeNull();
    expect(updateCardSchema.safeParse({ dueAt: '12/12/2026' }).success).toBe(false);
    expect(updateCardSchema.safeParse({ description: 'x'.repeat(10_001) }).success).toBe(false);
  });

  it('defaults a label name to an empty string', () => {
    expect(createLabelSchema.parse({ color: 'RED' })).toEqual({ name: '', color: 'RED' });
    expect(createLabelSchema.safeParse({ color: 'BLACK' }).success).toBe(false);
  });
});

describe('query schemas', () => {
  it('coerces and bounds the limit', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(paginationQuerySchema.parse({ limit: '50' }).limit).toBe(50);
    expect(paginationQuerySchema.safeParse({ limit: '51' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ cursor: 'a b' }).success).toBe(false);
  });

  it('parses query booleans strictly', () => {
    expect(notificationsQuerySchema.parse({ unreadOnly: 'true' }).unreadOnly).toBe(true);
    expect(notificationsQuerySchema.parse({}).unreadOnly).toBe(false);
    expect(notificationsQuerySchema.safeParse({ unreadOnly: 'yes' }).success).toBe(false);
  });

  it('validates search filters', () => {
    expect(searchCardsQuerySchema.parse({ q: 'ab', assigneeId: 'me', due: 'overdue' }).q).toBe(
      'ab',
    );
    expect(searchCardsQuerySchema.safeParse({ q: 'a' }).success).toBe(false);
    expect(searchCardsQuerySchema.safeParse({ due: 'tomorrow' }).success).toBe(false);
    expect(searchCardsQuerySchema.safeParse({ assigneeId: 'someone' }).success).toBe(false);
  });

  it('validates uuid params', () => {
    const schema = idParamSchema('cardId');
    expect(schema.parse({ cardId: UUID })).toEqual({ cardId: UUID });
    expect(schema.safeParse({ cardId: '123' }).success).toBe(false);
  });
});

describe('attachment helpers', () => {
  it('requires a whitelisted MIME type with a matching extension', () => {
    expect(isAllowedAttachment('photo.PNG', 'image/png')).toBe(true);
    expect(isAllowedAttachment('photo.jpg', 'image/png')).toBe(false);
    expect(isAllowedAttachment('setup.exe', 'application/octet-stream')).toBe(false);
    expect(isAllowedAttachment('README', 'text/plain')).toBe(false);
  });

  it('sanitises file names', () => {
    expect(sanitizeFileName('../evil\u0000name.txt')).toBe('..evilname.txt');
    expect(sanitizeFileName('x'.repeat(300))).toHaveLength(255);
    expect(sanitizeFileName('\u0001')).toBe('file');
  });
});

import type { ExtendedError } from 'socket.io';
import type { AccessTokenVerification } from '../auth/access-token.service';
import { REALTIME_LIMITS } from './realtime.types';
import {
  createSocketAuthMiddleware,
  extractHandshakeToken,
  type HandshakeSocket,
} from './socket-auth.middleware';

const USER_ID = '11111111-1111-4111-8111-111111111111';

function setup(result: AccessTokenVerification | Error) {
  const verify = jest.fn<Promise<AccessTokenVerification>, [string]>(() =>
    result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
  );
  const logger = { debug: jest.fn() };
  const middleware = createSocketAuthMiddleware({ verify }, logger);

  async function handshake(
    auth: unknown,
  ): Promise<{ socket: HandshakeSocket; err?: ExtendedError }> {
    const socket: HandshakeSocket = {
      id: 'socket-1',
      handshake: {
        auth,
        headers: { cookie: 'tf_refresh=secret-cookie', authorization: 'Bearer secret-header' },
        query: { token: 'secret-query' },
        url: '/socket.io/?token=secret-query',
      },
      data: {},
    };
    const err = await new Promise<ExtendedError | undefined>((resolve) => {
      middleware(socket, resolve);
    });
    return { socket, err };
  }
  return { verify, logger, handshake };
}

describe('extractHandshakeToken', () => {
  it.each([
    ['a string token', { token: 'abc.def.ghi' }, 'abc.def.ghi'],
    ['a Bearer-prefixed token', { token: 'Bearer abc.def.ghi' }, 'abc.def.ghi'],
    ['surrounding spaces', { token: '  abc  ' }, 'abc'],
  ])('accepts %s', (_label, auth, expected) => {
    expect(extractHandshakeToken(auth)).toBe(expected);
  });

  it.each([
    ['no auth object', undefined],
    ['null auth', null],
    ['auth without token', {}],
    ['a non-string token', { token: 42 }],
    ['an empty token', { token: '   ' }],
    ['an oversized token', { token: 'x'.repeat(REALTIME_LIMITS.maxTokenLength + 1) }],
  ])('rejects %s', (_label, auth) => {
    expect(extractHandshakeToken(auth)).toBeNull();
  });
});

describe('createSocketAuthMiddleware', () => {
  it('accepts a valid token and sets socket.data.userId', async () => {
    const { verify, handshake } = setup({ ok: true, user: { id: USER_ID, email: 'a@x.test' } });

    const { socket, err } = await handshake({ token: 'valid' });

    expect(err).toBeUndefined();
    expect(socket.data).toEqual({ userId: USER_ID });
    expect(verify).toHaveBeenCalledWith('valid');
  });

  it('erases every credential from the handshake: the Redis adapter publishes it', async () => {
    const { handshake } = setup({ ok: true, user: { id: USER_ID, email: 'a@x.test' } });

    const { socket } = await handshake({ token: 'secret-token' });

    expect(socket.handshake.auth).toEqual({});
    expect(JSON.stringify(socket)).not.toContain('secret');
  });

  it('answers AUTH_TOKEN_EXPIRED for an expired token', async () => {
    const { handshake } = setup({ ok: false, reason: 'expired' });

    const { socket, err } = await handshake({ token: 'expired' });

    expect(err?.message).toBe('UNAUTHORIZED');
    expect(err?.data).toEqual({ code: 'AUTH_TOKEN_EXPIRED' });
    expect(socket.data.userId).toBeUndefined();
  });

  it('answers UNAUTHORIZED for an invalid token', async () => {
    const { handshake } = setup({ ok: false, reason: 'invalid' });

    const { err } = await handshake({ token: 'forged' });

    expect(err?.message).toBe('UNAUTHORIZED');
    expect(err?.data).toEqual({ code: 'UNAUTHORIZED' });
  });

  it('answers UNAUTHORIZED without verifying when the token is missing', async () => {
    const { verify, handshake } = setup({ ok: true, user: { id: USER_ID, email: 'a@x.test' } });

    const { socket, err } = await handshake({});

    expect(err?.data).toEqual({ code: 'UNAUTHORIZED' });
    expect(verify).not.toHaveBeenCalled();
    expect(socket.data.userId).toBeUndefined();
  });

  it('fails closed if verification throws', async () => {
    const { handshake } = setup(new Error('boom'));

    const { err } = await handshake({ token: 'whatever' });

    expect(err?.data).toEqual({ code: 'UNAUTHORIZED' });
  });

  it('never logs the token', async () => {
    const { logger, handshake } = setup({ ok: false, reason: 'invalid' });

    await handshake({ token: 'super-secret-token' });

    const logged = logger.debug.mock.calls.flat().join(' ');
    expect(logged).not.toContain('super-secret-token');
  });
});

import type { Server } from 'node:http';
import {
  API_PREFIX,
  apiErrorBodySchema,
  type ApiErrorBody,
  type ErrorCode,
} from '@taskflow/shared';
import request, { type Response, type Test } from 'supertest';
import { TEST_ORIGIN } from '../constants';

export { TEST_ORIGIN };

export const REFRESH_COOKIE = 'tf_refresh';

export interface RequestOptions {
  /** Access token: sent as `Authorization: Bearer`. */
  token?: string;
  /** Raw `Cookie` header, e.g. `tf_refresh=...` (see `refreshCookie`). */
  cookie?: string;
  /**
   * `Origin` header. `POST /auth/*` sends `http://localhost:5173` unless this is given;
   * pass `null` to omit the header on purpose.
   */
  origin?: string | null;
  /** Extra request headers, e.g. `X-Client-Mutation-Id`. */
  headers?: Record<string, string>;
}

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

/**
 * Thin Supertest wrapper: prefixes `/api/v1`, adds the bearer token / cookie and always sets the
 * `Origin` header on `POST /auth/*` (Q20) unless the test removes it explicitly.
 */
export class TestClient {
  constructor(private readonly httpServer: Server) {}

  private send(method: Method, path: string, options: RequestOptions, body?: object): Test {
    const url = `${API_PREFIX}${path}`;
    const req = request(this.httpServer)[method](url);
    if (options.token) {
      req.set('Authorization', `Bearer ${options.token}`);
    }
    if (options.cookie) {
      req.set('Cookie', options.cookie);
    }
    const origin =
      options.origin === undefined && method === 'post' && path.startsWith('/auth/')
        ? TEST_ORIGIN
        : options.origin;
    if (origin) {
      req.set('Origin', origin);
    }
    for (const [name, value] of Object.entries(options.headers ?? {})) {
      req.set(name, value);
    }
    if (body !== undefined) {
      req.send(body);
    }
    return req;
  }

  get(path: string, options: RequestOptions = {}): Test {
    return this.send('get', path, options);
  }

  post(path: string, body?: object, options: RequestOptions = {}): Test {
    return this.send('post', path, options, body);
  }

  put(path: string, body?: object, options: RequestOptions = {}): Test {
    return this.send('put', path, options, body);
  }

  patch(path: string, body?: object, options: RequestOptions = {}): Test {
    return this.send('patch', path, options, body);
  }

  delete(path: string, options: RequestOptions = {}): Test {
    return this.send('delete', path, options);
  }

  /** Same as the verb methods but with a method chosen at run time (table-driven tests). */
  call(method: Uppercase<Method>, path: string, body: object | undefined, options: RequestOptions) {
    return this.send(method.toLowerCase() as Method, path, options, body);
  }
}

export interface ParsedCookie {
  name: string;
  value: string;
  /** Lower-cased attribute names; flags (HttpOnly, Secure) map to `true`. */
  attributes: Record<string, string | true>;
}

/** All `Set-Cookie` headers of a response, parsed. */
export function setCookies(res: Response): ParsedCookie[] {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return (raw ?? []).map((line) => {
    const [pair = '', ...rest] = line.split(';').map((part) => part.trim());
    const eq = pair.indexOf('=');
    const attributes: ParsedCookie['attributes'] = {};
    for (const attribute of rest) {
      const at = attribute.indexOf('=');
      if (at === -1) {
        attributes[attribute.toLowerCase()] = true;
      } else {
        attributes[attribute.slice(0, at).toLowerCase()] = attribute.slice(at + 1);
      }
    }
    return { name: pair.slice(0, eq), value: pair.slice(eq + 1), attributes };
  });
}

/** The `tf_refresh` Set-Cookie of a response, or undefined. */
export function refreshSetCookie(res: Response): ParsedCookie | undefined {
  return setCookies(res).find((cookie) => cookie.name === REFRESH_COOKIE);
}

/** `Cookie` request header value for a raw refresh token. */
export function refreshCookieHeader(token: string): string {
  return `${REFRESH_COOKIE}=${token}`;
}

/** Asserts the status and the standard error body (spec 10.3) with the exact error code. */
export function expectError(res: Response, status: number, code: ErrorCode): ApiErrorBody {
  expect({ status: res.status, code: (res.body as ApiErrorBody).error?.code }).toEqual({
    status,
    code,
  });
  return apiErrorBodySchema.parse(res.body) as ApiErrorBody;
}

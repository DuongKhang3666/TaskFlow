import { type AuthResponse, ErrorCode, HEADERS } from '@taskflow/shared';
import {
  ApiError,
  isApiError,
  NetworkError,
  parseRetryAfter,
  SessionEndedError,
} from './api-error';
import {
  commitSession,
  expireSession,
  getAccessToken,
  getRemoteSessionVersion,
  getSession,
  getSessionEpoch,
} from './auth-session';
import { env } from './env';
import { createMutationId } from './mutation-registry';

/** Wait before retrying `/auth/refresh` after `REFRESH_TOKEN_ROTATED` (spec 5.3). */
export const ROTATED_RETRY_DELAY_MS = 500;

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
export type QueryParams = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  method?: HttpMethod;
  /** Plain value -> JSON; `FormData` -> multipart; `undefined` -> no body. */
  body?: unknown;
  query?: QueryParams;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Reuse an id created with `createMutationId()` (e.g. by optimistic code). Non-GET only. */
  mutationId?: string;
  /** Let the request outlive the page (used by logout). */
  keepalive?: boolean;
  /** `false` for requests that must not carry the Bearer token nor trigger a refresh. */
  auth?: boolean;
}

export interface ApiResponse<T> {
  data: T;
  status: number;
  /** `X-Client-Mutation-Id` sent with this request (`null` for GET). */
  mutationId: string | null;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function buildUrl(path: string, query?: QueryParams): string {
  const url = `${env.VITE_API_BASE_URL}${path}`;
  if (!query) {
    return url;
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) {
      params.set(key, String(value));
    }
  }
  const search = params.toString();
  return search ? `${url}?${search}` : url;
}

function parseBody(text: string): unknown {
  if (text === '') {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function send<T>(
  path: string,
  options: RequestOptions,
  token: string | null,
  mutationId: string | null,
): Promise<ApiResponse<T>> {
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (mutationId) {
    headers.set(HEADERS.clientMutationId, mutationId);
  }
  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method: options.method ?? 'GET',
      headers,
      body,
      credentials: 'include',
      keepalive: options.keepalive,
      signal: options.signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new NetworkError({ cause: error });
  }

  const parsed = parseBody(await response.text());
  if (!response.ok) {
    throw ApiError.fromBody(
      response.status,
      parsed,
      parseRetryAfter(response.headers.get(HEADERS.retryAfter)),
    );
  }
  return { data: parsed as T, status: response.status, mutationId };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- refresh single-flight (US-AUTH-03, spec 5.3) ----------------------------------------------

let refreshPromise: Promise<AuthResponse> | null = null;

async function callRefreshEndpoint(epochBefore: number): Promise<AuthResponse> {
  const { data } = await send<AuthResponse>('/auth/refresh', { method: 'POST' }, null, null);
  if (getSessionEpoch() !== epochBefore) {
    throw new SessionEndedError(); // logged out meanwhile: do not resurrect the session
  }
  commitSession(data);
  return data;
}

async function refreshWithRotationRetry(): Promise<AuthResponse> {
  const remoteVersionBefore = getRemoteSessionVersion();
  const epochBefore = getSessionEpoch();
  try {
    return await callRefreshEndpoint(epochBefore);
  } catch (error) {
    if (!isApiError(error) || error.code !== ErrorCode.REFRESH_TOKEN_ROTATED) {
      throw error;
    }
    // Another tab just rotated the cookie: wait, then retry ONCE without logging out.
    await delay(ROTATED_RETRY_DELAY_MS);
    const synced = getSession();
    if (synced && getRemoteSessionVersion() !== remoteVersionBefore) {
      return synced; // that tab already broadcast its fresh session
    }
    return await callRefreshEndpoint(epochBefore);
  }
}

async function performRefresh(): Promise<AuthResponse> {
  try {
    return await refreshWithRotationRetry();
  } catch (error) {
    if (isApiError(error) && error.code === ErrorCode.REFRESH_TOKEN_INVALID) {
      expireSession('REFRESH_TOKEN_INVALID');
    } else if (isApiError(error) && error.code === ErrorCode.REFRESH_TOKEN_REUSED) {
      expireSession('REFRESH_TOKEN_REUSED');
    }
    throw error;
  }
}

/** Resolves once any in-flight refresh settled (success or failure); never rejects. */
export function waitForPendingRefresh(): Promise<void> {
  return (refreshPromise ?? Promise.resolve()).then(
    () => undefined,
    () => undefined,
  );
}

/**
 * Exchanges the `tf_refresh` cookie for a new access token. Concurrent callers share ONE request.
 * `REFRESH_TOKEN_INVALID` / `REFRESH_TOKEN_REUSED` end the session locally (see `expireSession`);
 * this endpoint is never retried through the 401 interceptor, so there is no refresh loop.
 */
export function refreshSession(): Promise<AuthResponse> {
  refreshPromise ??= performRefresh().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

function isUnauthorized(error: unknown): boolean {
  return isApiError(error) && error.status === 401 && error.code === ErrorCode.UNAUTHORIZED;
}

/** Runs `run` with the current token; on `401 UNAUTHORIZED` refreshes (once) and replays once. */
async function withAuthRetry<T>(
  run: (token: string | null) => Promise<T>,
  useAuth: boolean,
): Promise<T> {
  const usedToken = useAuth ? getAccessToken() : null;
  const epochAtStart = getSessionEpoch();
  try {
    return await run(usedToken);
  } catch (error) {
    if (!useAuth || !isUnauthorized(error)) {
      throw error;
    }
    if (getSessionEpoch() !== epochAtStart) {
      // Logged out while this request was in flight: never start a refresh on behalf of it.
      throw new SessionEndedError();
    }
    const latest = getAccessToken();
    // A newer token already exists (another request refreshed after ours was sent): just replay.
    const token =
      latest !== null && latest !== usedToken ? latest : (await refreshSession()).accessToken;
    return await run(token);
  }
}

// --- public API --------------------------------------------------------------------------------

/** Full variant: also returns the `X-Client-Mutation-Id` that was sent. */
export function requestWithMeta<T>(
  path: string,
  options: RequestOptions = {},
): Promise<ApiResponse<T>> {
  const method = options.method ?? 'GET';
  // Auth endpoints (login, refresh, logout, ...) never take part in optimistic updates.
  const mutationId =
    method === 'GET' || path.startsWith('/auth/')
      ? null
      : (options.mutationId ?? createMutationId());
  return withAuthRetry(
    (token) => send<T>(path, { ...options, method }, token, mutationId),
    options.auth !== false,
  );
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return (await requestWithMeta<T>(path, options)).data;
}

type BodylessOptions = Omit<RequestOptions, 'method' | 'body'>;

/**
 * Typed JSON helpers. Every non-GET call sends a fresh (registered) `X-Client-Mutation-Id`;
 * pass `{ mutationId }` to reuse one you created, or use `requestWithMeta` to read it back.
 */
export const api = {
  get: <T>(path: string, options?: BodylessOptions) =>
    request<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: BodylessOptions) =>
    request<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: BodylessOptions) =>
    request<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: BodylessOptions) =>
    request<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T = void>(path: string, options?: BodylessOptions) =>
    request<T>(path, { ...options, method: 'DELETE' }),
};

// --- uploads with progress (XHR; fetch has no upload progress) -------------------------------

export interface UploadProgress {
  loaded: number;
  total: number;
  /** 0..1 */
  ratio: number;
}

export interface UploadOptions {
  method?: 'POST' | 'PUT' | 'PATCH';
  signal?: AbortSignal;
  onProgress?: (progress: UploadProgress) => void;
  mutationId?: string;
}

function sendXhr<T>(
  path: string,
  formData: FormData,
  options: UploadOptions,
  token: string | null,
  mutationId: string,
): Promise<ApiResponse<T>> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(options.method ?? 'POST', buildUrl(path));
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader(HEADERS.clientMutationId, mutationId);
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        options.onProgress?.({
          loaded: event.loaded,
          total: event.total,
          ratio: event.total === 0 ? 1 : event.loaded / event.total,
        });
      }
    };
    xhr.onload = () => {
      const parsed = parseBody(xhr.responseText);
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ data: parsed as T, status: xhr.status, mutationId });
      } else {
        reject(
          ApiError.fromBody(
            xhr.status,
            parsed,
            parseRetryAfter(xhr.getResponseHeader(HEADERS.retryAfter)),
          ),
        );
      }
    };
    xhr.onerror = () => reject(new NetworkError());
    xhr.onabort = () => reject(new DOMException('Upload aborted', 'AbortError'));

    const { signal } = options;
    if (signal) {
      if (signal.aborted) {
        reject(new DOMException('Upload aborted', 'AbortError'));
        return;
      }
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.send(formData);
  });
}

/** Multipart upload with progress; shares the Bearer token and the refresh single-flight. */
export function upload<T>(
  path: string,
  formData: FormData,
  options: UploadOptions = {},
): Promise<ApiResponse<T>> {
  const mutationId = options.mutationId ?? createMutationId();
  return withAuthRetry((token) => sendXhr<T>(path, formData, options, token, mutationId), true);
}

// HTTP client for the ShyPy API (contract: docs/api.md).
// - All paths are under /v1 and are passed WITHOUT the prefix: api.get('/topics').
// - JSON in camelCase. Errors: { error: { code, message, details } } -> ApiError.
// - Lists: { items, nextCursor } with ?cursor=&limit=.
// - On 401 the client refreshes the session once (single flight), retries, and signs out if that fails.
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import i18n from '@/i18n';

import { localServerMessage } from './serverMessage';

// Without EXPO_PUBLIC_API_URL the API is expected on the machine that serves the bundle, so the same
// start works on an emulator, a simulator and a real phone on the same Wi-Fi. The Android emulator
// reaches that machine at 10.0.2.2 when the bundle came through a loopback address.
function defaultUrl(): string {
  const port = process.env.EXPO_PUBLIC_API_PORT || '8080';
  const loopback = Platform.OS === 'android' ? '10.0.2.2' : 'localhost';
  // On the web the page's own address is that machine (a phone's browser opens http://<computer>:8082).
  const devHost = Platform.OS === 'web' ? (globalThis.location?.hostname ?? '') : (Constants.expoConfig?.hostUri ?? '').split(':')[0];
  const host = !devHost || devHost === 'localhost' || devHost === '127.0.0.1' ? loopback : devHost;
  return `http://${host}:${port}`;
}
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || defaultUrl()).replace(/\/+$/, '');
export const API_BASE = `${API_URL}/v1`;
const APP_VERSION = Constants.expoConfig?.version ?? '';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
  /** No answer from the server (offline, DNS, timeout). */
  get isNetwork() {
    return this.status === 0;
  }
}

export type Page<T> = { items: T[]; nextCursor: string | null };
export type Query = Record<string, string | number | boolean | null | undefined | readonly (string | number)[]>;

type Tokens = { accessToken: string; refreshToken: string };
type AuthHooks = {
  getTokens: () => Tokens | null;
  setTokens: (tokens: Tokens) => void | Promise<void>;
  onSignOut: () => void | Promise<void>;
};

// The auth store registers itself here. This avoids an import cycle between client and store.
let auth: AuthHooks = { getTokens: () => null, setTokens: () => {}, onSignOut: () => {} };
export function configureAuth(hooks: AuthHooks) {
  auth = hooks;
}

export function buildUrl(path: string, query?: Query): string {
  const qs: string[] = [];
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === null || v === '') continue;
    qs.push(`${encodeURIComponent(k)}=${encodeURIComponent(Array.isArray(v) ? v.join(',') : String(v))}`);
  }
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}${qs.length ? `?${qs.join('&')}` : ''}`;
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as { error?: { code?: string; message?: string; details?: Record<string, unknown> } };
    if (body?.error) return new ApiError(res.status, body.error.code ?? 'unknown', body.error.message ?? `Request failed (${res.status})`, body.error.details ?? {});
  } catch {
    // Not JSON: fall through.
  }
  return new ApiError(res.status, res.status === 429 ? 'rate_limited' : 'unknown', `Request failed (${res.status})`);
}

// Screens can mount (deep link, web reload) before the saved session has been read from storage.
// Authenticated requests wait for that read, so they never go out without a token and trigger a pointless refresh.
let markTokensReady: () => void = () => {};
const tokensReady = new Promise<void>((resolve) => {
  markTokensReady = resolve;
});
/** Called by the auth store once saved tokens have been loaded (or found missing). */
export const sessionLoaded = (): void => markTokensReady();

let refreshing: Promise<boolean> | null = null;
function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    const tokens = auth.getTokens();
    if (!tokens?.refreshToken) return false;
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: tokens.refreshToken }) });
      if (!res.ok) return false;
      const next = (await res.json()) as Tokens;
      await auth.setTokens(next);
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export type RequestOptions = { query?: Query; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal; /** Skip the Authorization header and the refresh flow (sign-in calls). */ anonymous?: boolean; /** Milliseconds before the request is abandoned (default 15 s). */ timeout?: number };

export async function request<T>(method: string, path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  // App version and platform travel with every call: the server attaches them to analytics events (never any text).
  const headers: Record<string, string> = { Accept: 'application/json', 'X-App-Version': APP_VERSION, 'X-Platform': Platform.OS, ...opts.headers };
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  if (opts.body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (!opts.anonymous) await tokensReady;
  const tokens = opts.anonymous ? null : auth.getTokens();
  if (tokens?.accessToken) headers.Authorization = `Bearer ${tokens.accessToken}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeout ?? 15000);
  opts.signal?.addEventListener('abort', () => controller.abort());

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), { method, headers, body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body), signal: controller.signal });
  } catch {
    throw new ApiError(0, 'network', 'No connection');
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 401 && !opts.anonymous && !retried) {
    if (await refreshSession()) return request<T>(method, path, opts, true);
    await auth.onSignOut();
    throw new ApiError(401, 'unauthorized', 'Please sign in again.');
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const api = {
  get: <T>(path: string, query?: Query, opts?: RequestOptions) => request<T>('GET', path, { ...opts, query }),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('POST', path, { ...opts, body }),
  put: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('PUT', path, { ...opts, body }),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('PATCH', path, { ...opts, body }),
  delete: <T>(path: string, opts?: RequestOptions) => request<T>('DELETE', path, opts),
};

/** Multipart upload. The file goes in the `file` part, extra fields as text parts. */
export async function upload<T>(path: string, fileUri: string, fields: Record<string, string> = {}, file: { name?: string; type?: string } = {}): Promise<T> {
  const form = new FormData();
  const name = file.name ?? fileUri.split('/').pop() ?? 'upload';
  const type = file.type ?? (/\.png$/i.test(name) ? 'image/png' : /\.(m4a|aac|mp4)$/i.test(name) ? 'audio/mp4' : 'image/jpeg');
  if (Platform.OS === 'web') {
    const blob = await (await fetch(fileUri)).blob();
    form.append('file', blob, name);
  } else {
    // React Native's FormData accepts this file descriptor.
    form.append('file', { uri: fileUri, name, type } as unknown as Blob);
  }
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return request<T>('POST', path, { body: form, timeout: 60000 });
}

/** Turn any thrown value into text that is safe to show. */
export function errorMessage(e: unknown, fallback = 'Something went wrong. Try again.'): string {
  if (e instanceof ApiError) return e.isNetwork ? String(i18n.t('common:error.network')) : (localServerMessage(e) ?? fallback);
  return fallback;
}

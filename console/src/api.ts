// Client for the staff API (contract: docs/api.md, "Moderator console API").
// The session lives in sessionStorage: closing the tab signs the moderator out.
export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8080').replace(/\/+$/, '');
const BASE = `${API_URL}/v1`;
const KEY = 'shypy.console.session';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

type Session = { accessToken: string; refreshToken: string };
let session: Session | null = load();
const listeners = new Set<() => void>();

function load(): Session | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}

function save(next: Session | null) {
  session = next;
  if (next) sessionStorage.setItem(KEY, JSON.stringify(next));
  else sessionStorage.removeItem(KEY);
  listeners.forEach((fn) => fn());
}

export function onSessionChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export type Claims = { sub: string; role: string };

/** The signed-in staff member, read from the access token. The server checks the role again on every call. */
export function currentStaff(): Claims | null {
  if (!session) return null;
  try {
    const body = session.accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(body)) as Claims;
    return claims.role === 'moderator' || claims.role === 'admin' ? claims : null;
  } catch {
    return null;
  }
}

async function send(method: string, path: string, body?: unknown, token?: string): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json', 'X-Platform': 'console' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    return await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'network', 'Could not reach the server. Check your connection and try again.');
  }
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(res.status, e?.code ?? 'error', e?.message ?? `The server answered ${res.status}.`, e?.details);
  }
  return data as T;
}

let refreshing: Promise<boolean> | null = null;

function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      if (!session) return false;
      const next = await parse<Session>(await send('POST', '/auth/refresh', { refreshToken: session.refreshToken }));
      save(next);
      return true;
    } catch {
      save(null);
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res = await send(method, path, body, session?.accessToken);
  if (res.status === 401 && session && (await refresh())) {
    res = await send(method, path, body, session?.accessToken);
  }
  if (res.status === 401) save(null);
  return parse<T>(res);
}

export type List<T> = { items: T[]; nextCursor: string | null };
const page = (cursor?: string | null) => (cursor ? `&cursor=${encodeURIComponent(cursor)}` : '');

export type TargetRef = { type: string; id: string };
export type StaffUser = { id: string; nickname: string; status: string; role?: string; createdAt?: string };
export type Reporter = { id: string; actioned: number; dismissed: number; weight: number };
export type QueueItem = {
  id: string;
  target: TargetRef;
  targetUser: StaffUser | null;
  reason: string;
  details: string;
  priority: number;
  reportCount: number;
  system: boolean;
  reporter: Reporter | null;
  createdAt: string;
  dueAt: string;
};
export type EvidenceMessage = {
  id: string;
  senderId?: string | null;
  authorId?: string | null;
  kind: string;
  text: string | null;
  mediaUrl: string | null;
  status?: string;
  createdAt: string;
};
export type Evidence = {
  url?: string | null;
  avatar?: boolean;
  messages?: EvidenceMessage[];
  reportedMessageId?: string;
  message?: EvidenceMessage;
  note?: string | null;
  name?: string;
  callType?: string;
  connectedAt?: string | null;
  endedAt?: string | null;
  createdAt?: string;
};
export type Restriction = {
  id: string;
  level: string;
  features: string[];
  rule: string;
  reason: string;
  content: string | null;
  startsAt: string;
  endsAt: string | null;
  appeal: { status: string; text?: string; reply?: string; decidedAt?: string };
};
export type Template = { key: string; rule: string; en: string; hi: string };
export type CaseView = {
  report: QueueItem & { status: string; decision: string | null; clubId: string | null; evidence: Evidence | null; closedAt: string | null };
  content: string | null;
  history: {
    reports: { id: string; target: TargetRef; reason: string; status: string; decision: string | null; createdAt: string }[];
    restrictions: (Restriction & { active: boolean })[];
  };
  templates: Template[];
};
export type Action = 'dismiss' | 'warn' | 'limit' | 'suspend' | 'ban' | 'remove_content';
export type ActionBody = { action: Action; templateKey?: string; note?: string; features?: string[]; days?: number; removeContent?: boolean };
export type Appeal = { id: string; user: StaffUser; text: string; createdAt: string; dueAt: string; overdue: boolean; canDecide: boolean; restriction: Restriction };
export type Ticket = {
  id: string;
  ticket: string;
  kind: 'grievance' | 'contact';
  userId: string | null;
  subject: string;
  text: string;
  email: string | null;
  status: 'open' | 'closed';
  createdAt: string;
  dueAt: string | null;
  overdue: boolean;
  reply: string | null;
  repliedAt: string | null;
};
export type Crash = { id: string; message: string; stack: string; fatal: boolean; platform: string; appVersion: string; count: number; firstAt: string; lastAt: string };
export type AuditEntry = { id: string; actorId: string | null; action: string; target: TargetRef | null; data: unknown; createdAt: string };

export type ReviewPhoto = { id: string; userId: string; nickname: string; purpose: string; url: string; createdAt: string };
export type PhotoReason = 'nudity' | 'minor' | 'violence' | 'other';
export type LegalNotice = {
  id: string;
  reference: string;
  authority: string;
  summary: string;
  targetType: string | null;
  targetId: string | null;
  receivedAt: string;
  dueAt: string;
  overdue: boolean;
  status: 'open' | 'done';
  actionTaken: string | null;
  closedAt: string | null;
};
export type NewLegalNotice = { reference: string; authority: string; summary: string; targetType?: string; targetId?: string; receivedAt?: string };
export type AdminClub = {
  id: string;
  name: string;
  category: string;
  access: string;
  status: string;
  memberCount: number;
  leaderId: string;
  leaderNickname: string;
  openReports: number;
  upheldReports: number;
  liveRoom: boolean;
  createdAt: string;
  leaderActiveAt: string;
};

export type LimitView = { key: string; value: number; default: number; stored: number | null };
/** One price list: promote, plusPlans, coinPacks or spendLimits. `value` is the list in force. */
export type PriceView = { key: string; value: unknown[]; default: unknown[]; stored: boolean };

export const api = {
  startCode: (to: string) =>
    // Staff sign in with the same one-time code as the app; the role on the account decides access.
    fetchStart(to).then((res) => parse<{ requestId: string; devCode?: string }>(res)),
  async verifyCode(requestId: string, code: string): Promise<boolean> {
    save(await parse<Session>(await send('POST', '/auth/otp/verify', { requestId, code })));
    if (currentStaff()) return true;
    await api.signOut();
    return false;
  },
  async signOut() {
    const token = session?.accessToken;
    save(null);
    if (token) await send('POST', '/auth/logout', undefined, token).catch(() => undefined);
  },

  queue: (priority: number, cursor?: string | null) =>
    call<List<QueueItem> & { overdue: number }>('GET', `/admin/queue?limit=30${priority ? `&priority=${priority}` : ''}${page(cursor)}`),
  caseView: (id: string) => call<CaseView>('GET', `/admin/cases/${id}`),
  act: (id: string, body: ActionBody) => call<{ report: { status: string } }>('POST', `/admin/cases/${id}/action`, body),
  appeals: (cursor?: string | null) => call<List<Appeal> & { overdue: number }>('GET', `/admin/appeals?limit=30${page(cursor)}`),
  decideAppeal: (id: string, decision: 'upheld' | 'overturned', reply: string) =>
    call<{ status: string }>('POST', `/admin/appeals/${id}`, { decision, reply }),
  tickets: (kind: string, status: string, cursor?: string | null) =>
    call<List<Ticket> & { overdue: number }>(
      'GET',
      `/admin/tickets?limit=30${kind ? `&kind=${kind}` : ''}${status ? `&status=${status}` : ''}${page(cursor)}`,
    ),
  replyTicket: (id: string, text: string) => call<{ status: string }>('POST', `/admin/tickets/${id}/reply`, { text }),
  photos: (cursor?: string | null) => call<List<ReviewPhoto> & { waiting: number }>('GET', `/admin/photos?limit=24${page(cursor)}`),
  decidePhoto: (id: string, decision: 'approve' | 'reject', reason?: PhotoReason) =>
    call<{ id: string; status: string }>('POST', `/admin/photos/${id}`, { decision, reason }),
  legal: (status: string, cursor?: string | null) =>
    call<List<LegalNotice> & { overdue: number }>('GET', `/admin/legal?limit=30&status=${status}${page(cursor)}`),
  addLegal: (body: NewLegalNotice) => call<LegalNotice>('POST', '/admin/legal', body),
  closeLegal: (id: string, actionTaken: string, removeContent: boolean) =>
    call<LegalNotice>('POST', `/admin/legal/${id}/close`, { actionTaken, removeContent }),
  clubs: (status: string, q: string, cursor?: string | null) =>
    call<List<AdminClub>>('GET', `/admin/clubs?limit=30&status=${status}${q ? `&q=${encodeURIComponent(q)}` : ''}${page(cursor)}`),
  removeClub: (id: string, reason: string) => call<{ id: string; status: string }>('POST', `/admin/clubs/${id}/remove`, { reason }),
  limits: () => call<{ items: LimitView[] }>('GET', '/admin/limits'),
  setLimits: (limits: Record<string, number | null>) => call<{ items: LimitView[] }>('PUT', '/admin/limits', { limits }),
  prices: () => call<{ items: PriceView[] }>('GET', '/admin/prices'),
  setPrices: (prices: Record<string, unknown[] | null>) => call<{ items: PriceView[] }>('PUT', '/admin/prices', { prices }),
  wordlist: () => call<{ words: string[]; watch: string[] }>('GET', '/admin/wordlist'),
  saveWordlist: (words: string[], watch: string[]) => call<{ words: string[]; watch: string[] }>('PUT', '/admin/wordlist', { words, watch }),
  crashes: (cursor?: string | null) => call<List<Crash>>('GET', `/admin/crashes?limit=30${page(cursor)}`),
  audit: (action: string, actor: string, cursor?: string | null) =>
    call<List<AuditEntry>>(
      'GET',
      `/admin/audit?limit=50${action ? `&action=${encodeURIComponent(action)}` : ''}${actor ? `&actor=${encodeURIComponent(actor)}` : ''}${page(cursor)}`,
    ),
};

function fetchStart(to: string): Promise<Response> {
  const body = to.includes('@') ? { channel: 'email', email: to.trim() } : { channel: 'phone', phone: to.replace(/[\s-]/g, '') };
  return send('POST', '/auth/otp/start', body);
}

/** Evidence files are served by the API; relative paths get its origin. */
/** Only admins may change the word list or read the audit log; the server enforces it. */
export const isAdmin = () => currentStaff()?.role === 'admin';

export const mediaUrl = (url: string) => (url.startsWith('/') ? API_URL + url : url);

// Realtime connection: ${API}/v1/ws?token=<accessToken>. Messages are { type, data } in both directions.
// The socket connects while the user is signed in and the app is in the foreground, reconnects with
// exponential backoff + jitter, and sends { type: 'ping' } every 25 seconds. While the app is in the foreground
// it also sends { type: 'presence.focus' }: that is what keeps someone waiting on the Carousel "active" and
// their Available switch on (H7). The server throttles these, so sending one per heartbeat is fine.
//
//   const off = socket.on('request.incoming', (data) => ...);   // returns an unsubscribe function
//   socket.send('chat.typing', { conversationId });
//   useSocketEvent('topic.new', handler)                         // React hook, cleans up for you
import { usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { API_URL } from '@/api/client';
import { useAuth } from '@/state/auth';

export type SocketMessage<T = unknown> = { type: string; data: T };
export type SocketStatus = 'idle' | 'connecting' | 'open' | 'closed';
type Handler<T = any> = (data: T, message: SocketMessage<T>) => void;

const HEARTBEAT_MS = 25_000;
const MAX_BACKOFF_MS = 30_000;

class Socket {
  private ws: WebSocket | null = null;
  private handlers = new Map<string, Set<Handler>>();
  private statusHandlers = new Set<(status: SocketStatus) => void>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private attempts = 0;
  private wanted = false;
  private queue: string[] = [];
  /** The current route, reported with presence.focus. */
  screen = '';
  status: SocketStatus = 'idle';

  /** Listen for one message type. Use '*' for every message. Returns an unsubscribe function. */
  on<T = any>(type: string, handler: Handler<T>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler as Handler);
    return () => set.delete(handler as Handler);
  }

  onStatus(handler: (status: SocketStatus) => void): () => void {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  /** Send a message. While reconnecting, up to 20 messages are queued and sent on open. */
  send(type: string, data: unknown = {}): void {
    const payload = JSON.stringify({ type, data });
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(payload);
    else if (type !== 'ping') this.queue = [...this.queue.slice(-19), payload];
  }

  /** Tell the server the app is open and in front. Does nothing in the background or while disconnected. */
  focus(): void {
    if (AppState.currentState !== 'active' || this.ws?.readyState !== WebSocket.OPEN) return;
    this.send('presence.focus', { screen: this.screen });
  }

  /** Ask for a connection. Safe to call repeatedly. */
  connect(): void {
    this.wanted = true;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    this.open();
  }

  /** Close and stop reconnecting (sign-out, app in background). */
  disconnect(): void {
    this.wanted = false;
    this.cleanup();
    this.ws?.close();
    this.ws = null;
    this.setStatus('idle');
  }

  private setStatus(status: SocketStatus) {
    if (this.status === status) return;
    this.status = status;
    this.statusHandlers.forEach((h) => h(status));
  }

  private cleanup() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.heartbeat = null;
    this.retryTimer = null;
  }

  private open() {
    const token = useAuth.getState().accessToken;
    if (!token) return;
    this.cleanup();
    this.setStatus('connecting');
    const url = `${API_URL.replace(/^http/, 'ws')}/v1/ws?token=${encodeURIComponent(token)}`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.attempts = 0;
      this.setStatus('open');
      this.heartbeat = setInterval(() => {
        this.send('ping');
        this.focus();
      }, HEARTBEAT_MS);
      this.focus();
      const pending = this.queue;
      this.queue = [];
      pending.forEach((p) => ws.send(p));
    };
    ws.onmessage = (event) => {
      let msg: SocketMessage;
      try {
        msg = JSON.parse(String(event.data)) as SocketMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      this.handlers.get(msg.type)?.forEach((h) => h(msg.data, msg));
      this.handlers.get('*')?.forEach((h) => h(msg.data, msg));
    };
    ws.onerror = () => {
      // onclose follows and handles the retry.
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.cleanup();
      this.setStatus('closed');
      if (this.wanted) this.scheduleRetry();
    };
  }

  private scheduleRetry() {
    const base = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** this.attempts);
    const delay = base / 2 + Math.random() * (base / 2); // jitter: 50-100% of the backoff
    this.attempts += 1;
    this.retryTimer = setTimeout(() => {
      if (this.wanted) this.open();
    }, delay);
  }
}

export const socket = new Socket();

/** Keep the socket in step with the session and the app state. Call once in the root layout. */
export function useSocketLifecycle(): void {
  const signedIn = useAuth((s) => s.status === 'signedIn');
  const token = useAuth((s) => s.accessToken);
  const pathname = usePathname();
  useEffect(() => {
    socket.screen = pathname;
  }, [pathname]);
  useEffect(() => {
    if (!signedIn || !token) {
      socket.disconnect();
      return;
    }
    socket.connect();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        socket.connect();
        socket.focus();
      } else if (state === 'background') socket.disconnect();
    });
    return () => sub.remove();
  }, [signedIn, token]);
}

/** Subscribe to a socket message type for the life of a component. */
export function useSocketEvent<T = any>(type: string, handler: Handler<T>): void {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => socket.on<T>(type, (data, msg) => ref.current(data, msg)), [type]);
}

// Real calls where LiveKit's native module is missing (Expo Go): the call runs in LiveKit's browser
// client inside a WebView that <VoiceHost /> keeps mounted at the root of the app.
// Each session gets its own page; closing the session unmounts it, which releases the microphone.
//
// The WebView is a dot nobody sees while the call is voice. For video it becomes a transparent
// layer over the whole window ("stage") and draws each picture in the rectangle the call screen
// gives it with placeVideo(). The WebView picks the audio route (the loudspeaker while the
// microphone is open).
import { create } from 'zustand';

import { reachableMediaUrl } from '../mediaUrl';
import { Emitter, type VideoRect, type VideoState, type VoiceEvents, type VoiceSession } from '../types';

/** How long the page may take to load and report in. */
const READY_MS = 15_000;
/** How long a tidy goodbye may take before the page is closed anyway. */
const CLOSE_MS = 1_500;

export type VoicePage = {
  id: string;
  /** The page needs an https origin to reach a wss:// media server. */
  secure: boolean;
  /** A picture has a place on screen: the WebView covers the window instead of hiding. */
  stage: boolean;
};
/** Where the WebView itself sits in the window. */
export type HostFrame = { x: number; y: number; width: number; height: number };
type Inject = (js: string) => void;
type Message = { type: string; data: Record<string, unknown> | null };

/** The pages <VoiceHost /> must render, one per open session. */
export const useVoicePages = create<{ pages: VoicePage[] }>(() => ({ pages: [] }));

const sessions = new Map<string, WebViewVoiceSession>();
const injectors = new Map<string, Inject>();
let nextPage = 1;

/** Called by <VoiceHost /> as its WebViews come, go, speak and break. */
export const voiceBridge = {
  attach: (id: string, inject: Inject) => void injectors.set(id, inject),
  detach: (id: string) => void injectors.delete(id),
  message: (id: string, raw: string) => sessions.get(id)?.receive(raw),
  frame: (id: string, frame: HostFrame) => sessions.get(id)?.framed(frame),
  fail: (id: string, why: string) => sessions.get(id)?.broken(why),
};

const warn = (why: string) => {
  if (__DEV__) console.warn(`[voice] WebView call failed: ${why}`);
};

export class WebViewVoiceSession extends Emitter implements VoiceSession {
  readonly kind = 'webview' as const;
  readonly room = null;
  private readonly id = `voice-${nextPage++}`;
  private opened = false;
  private live = false;
  private nextCall = 1;
  private calls = new Map<number, { resolve: () => void; reject: (e: Error) => void }>();
  private ready: { resolve: () => void; reject: (e: Error) => void } | null = null;
  private video: VideoState = { local: false, remote: false };
  private rects: { local: VideoRect | null; remote: VideoRect | null } = { local: null, remote: null };
  private host: HostFrame | null = null;

  async connect(url: string, token: string): Promise<void> {
    const media = reachableMediaUrl(url);
    try {
      await this.open(media.startsWith('wss:'));
      await this.call('connect', { url: media, token });
    } catch (e) {
      warn(e instanceof Error ? e.message : String(e));
      this.close();
      throw e;
    }
  }

  async setMuted(muted: boolean): Promise<void> {
    await this.call('mute', { muted });
  }
  /** The WebView owns the audio route: there is nothing to switch. */
  async setSpeaker(): Promise<void> {}
  async setVolume(volume: number): Promise<void> {
    await this.call('volume', { volume });
  }
  async enableVideo(on: boolean): Promise<void> {
    await this.call('camera', { on });
  }
  async flipCamera(facing: 'user' | 'environment'): Promise<void> {
    await this.call('flip', { facing });
  }
  videoState(): VideoState {
    return this.video;
  }
  placeVideo(who: 'local' | 'remote', rect: VideoRect | null) {
    if (!this.opened) return;
    this.rects = { ...this.rects, [who]: rect };
    const stage = !!(this.rects.local || this.rects.remote);
    useVoicePages.setState((s) => (s.pages.some((p) => p.id === this.id && p.stage !== stage) ? { pages: s.pages.map((p) => (p.id === this.id ? { ...p, stage } : p)) } : s));
    this.layout();
  }

  async disconnect(): Promise<void> {
    if (!this.opened) return;
    this.live = false;
    try {
      await Promise.race([this.call('disconnect', {}), new Promise((r) => setTimeout(r, CLOSE_MS))]);
    } catch {
      // The page is going away either way.
    }
    this.close();
  }

  // ---- Called through voiceBridge ---------------------------------------------------------------

  receive(raw: string) {
    let msg: Message;
    try {
      msg = JSON.parse(raw) as Message;
    } catch {
      return;
    }
    const data = msg.data ?? {};
    switch (msg.type) {
      case 'ready':
        if (!data.client) this.ready?.reject(new Error('the LiveKit client did not load in the WebView'));
        else if (!data.media) this.ready?.reject(new Error(`the WebView has no microphone access (secure context: ${String(data.secure)})`));
        else this.ready?.resolve();
        this.ready = null;
        break;
      case 'reply': {
        const call = this.calls.get(data.id as number);
        this.calls.delete(data.id as number);
        if (data.error) call?.reject(new Error(String(data.error)));
        else call?.resolve();
        break;
      }
      case 'connected':
        this.live = true;
        this.emit('connected', undefined);
        break;
      case 'reconnecting':
        this.emit('reconnecting', undefined);
        break;
      case 'activeSpeakers':
        this.emit('activeSpeakers', data as VoiceEvents['activeSpeakers']);
        break;
      case 'participants':
        this.emit('participants', data as VoiceEvents['participants']);
        break;
      case 'quality':
        this.emit('quality', data as VoiceEvents['quality']);
        break;
      case 'video':
        this.video = { local: !!data.local, remote: !!data.remote };
        this.emit('video', this.video);
        break;
      case 'disconnected':
        if (!this.live) break; // our own goodbye, or a connect that failed: the caller already knows
        this.live = false;
        this.close();
        this.emit('disconnected', { reason: typeof data.reason === 'string' ? data.reason : undefined });
        break;
    }
  }

  /** <VoiceHost /> measured where the WebView is. */
  framed(frame: HostFrame) {
    this.host = frame;
    this.layout();
  }

  /** The WebView failed to load, or its process died. */
  broken(why: string) {
    if (!this.opened) return;
    const wasLive = this.live;
    this.live = false;
    warn(why);
    this.close(why);
    if (wasLive) this.emit('disconnected', { reason: why });
  }

  // ---- Internals --------------------------------------------------------------------------------

  /** Tell the page where the pictures go, measured from its own top left corner. */
  private layout() {
    if (!this.live) return;
    const at = (r: VideoRect | null) => (r ? { ...r, x: r.x - (this.host?.x ?? 0), y: r.y - (this.host?.y ?? 0) } : null);
    void this.call('layout', { rects: { local: at(this.rects.local), remote: at(this.rects.remote) }, host: this.host }).catch(() => {});
  }

  private open(secure: boolean): Promise<void> {
    this.opened = true;
    sessions.set(this.id, this);
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => this.ready?.reject(new Error('the voice WebView did not start')), READY_MS);
      this.ready = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      };
      useVoicePages.setState((s) => ({ pages: [...s.pages, { id: this.id, secure, stage: false }] }));
    });
  }

  private call(type: string, payload: Record<string, unknown>): Promise<void> {
    const inject = injectors.get(this.id);
    if (!this.opened || !inject) return Promise.reject(new Error('the voice WebView is closed'));
    const id = this.nextCall++;
    return new Promise<void>((resolve, reject) => {
      this.calls.set(id, { resolve, reject });
      inject(`window.__voice(${JSON.stringify({ ...payload, type, id })}); true;`);
    });
  }

  private close(why = 'the voice WebView is closed') {
    if (!this.opened) return;
    this.opened = false;
    sessions.delete(this.id);
    useVoicePages.setState((s) => ({ pages: s.pages.filter((p) => p.id !== this.id) }));
    const gone = new Error(why);
    this.ready?.reject(gone);
    this.ready = null;
    this.calls.forEach((c) => c.reject(gone));
    this.calls.clear();
    this.rects = { local: null, remote: null };
    if (this.video.local || this.video.remote) {
      this.video = { local: false, remote: false };
      this.emit('video', this.video);
    }
  }
}

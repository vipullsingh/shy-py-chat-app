export type VoiceQuality = 'excellent' | 'good' | 'poor' | 'lost';

export type VoiceEvents = {
  /** Media is flowing. */
  connected: void;
  /** The network dropped. The session keeps trying (the call screen ends it after 20 s). */
  reconnecting: void;
  /** The session ended. `reason` is a short machine string when known. */
  disconnected: { reason?: string };
  /** Identities (user ids) of the people speaking right now. */
  activeSpeakers: { identities: string[] };
  /** Connection quality, for this user (`local: true`) or the other side. */
  quality: { quality: VoiceQuality; local: boolean; identity?: string };
  /** Someone joined or left (live rooms). */
  participants: { identities: string[] };
  /** Whose camera picture is live. Only from sessions that draw video themselves (`videoState`). */
  video: VideoState;
};

export type VideoState = { local: boolean; remote: boolean };

/** Where one picture goes, in window coordinates. */
export type VideoRect = { x: number; y: number; width: number; height: number; radius: number; /** Width of the border around the window, left visible. */ frame: number; mirror: boolean };

export type VoiceEventName = keyof VoiceEvents;

/** One media session: a one-to-one call or a live room. */
export interface VoiceSession {
  /**
   * How the call is carried. 'livekit' = the platform's WebRTC (development build, browser).
   * 'webview' = LiveKit's browser client in a WebView (Expo Go): real voice and video, drawn by the
   * WebView, and the system picks the audio route. 'unavailable' = this build cannot make calls: connect() rejects.
   */
  readonly kind: 'livekit' | 'webview' | 'unavailable';
  connect(url: string, token: string): Promise<void>;
  setMuted(muted: boolean): Promise<void>;
  setSpeaker(on: boolean): Promise<void>;
  /** Playback volume of everyone else, 0 to 1. Only where the session has no LiveKit room to reach into. */
  setVolume?(volume: number): Promise<void>;
  enableVideo(on: boolean): Promise<void>;
  /**
   * Sessions that draw video themselves (the WebView in Expo Go) instead of exposing a LiveKit room
   * have these three: the screen says where each picture goes and asks whose camera is live.
   */
  placeVideo?(who: 'local' | 'remote', rect: VideoRect | null): void;
  videoState?(): VideoState;
  flipCamera?(facing: 'user' | 'environment'): Promise<void>;
  disconnect(): Promise<void>;
  /** Returns an unsubscribe function. */
  on<E extends VoiceEventName>(event: E, handler: (payload: VoiceEvents[E]) => void): () => void;
  /** The underlying LiveKit Room for video rendering, or null when the session has none here. */
  readonly room: unknown | null;
}

export class Emitter {
  private handlers = new Map<string, Set<(payload: any) => void>>();
  on<E extends VoiceEventName>(event: E, handler: (payload: VoiceEvents[E]) => void): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(handler);
    return () => set.delete(handler);
  }
  protected emit<E extends VoiceEventName>(event: E, payload: VoiceEvents[E]): void {
    this.handlers.get(event)?.forEach((h) => h(payload));
  }
}

import { Emitter, type VoiceSession } from './types';

/**
 * Stand-in used when the native WebRTC module is missing (Expo Go) or LiveKit is not configured.
 * It reports "connected" and a moving active speaker so every call screen can be built and tested,
 * but it carries no audio.
 */
export class SimulatedVoiceSession extends Emitter implements VoiceSession {
  readonly kind = 'simulated' as const;
  readonly room = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private live = false;

  async connect(): Promise<void> {
    await new Promise((r) => setTimeout(r, 600));
    this.live = true;
    this.emit('connected', undefined);
    this.emit('quality', { quality: 'good', local: true });
    let tick = 0;
    this.timer = setInterval(() => {
      tick += 1;
      this.emit('activeSpeakers', { identities: tick % 3 === 0 ? [] : [tick % 2 ? 'peer' : 'self'] });
    }, 1500);
  }
  async setMuted(): Promise<void> {}
  async setSpeaker(): Promise<void> {}
  async enableVideo(): Promise<void> {}
  async disconnect(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!this.live) return;
    this.live = false;
    this.emit('disconnected', { reason: 'local' });
  }
}

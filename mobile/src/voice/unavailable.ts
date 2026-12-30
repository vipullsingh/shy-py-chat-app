import { Emitter, type VoiceSession } from './types';

/**
 * Returned when this build cannot carry a call at all. It never pretends: connect() rejects, so
 * the call screen shows that it could not connect and a live room shows that audio failed.
 */
export class UnavailableVoiceSession extends Emitter implements VoiceSession {
  readonly kind = 'unavailable' as const;
  readonly room = null;

  async connect(): Promise<void> {
    throw new Error('this build cannot make calls');
  }
  async setMuted(): Promise<void> {}
  async setSpeaker(): Promise<void> {}
  async enableVideo(on: boolean): Promise<void> {
    if (on) throw new Error('this build cannot make calls');
  }
  async disconnect(): Promise<void> {}
}

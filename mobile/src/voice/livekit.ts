// LiveKit-backed session. livekit-client is loaded lazily so the app still starts when the native
// WebRTC module is missing; `platform` hides the native-only audio session calls.
import { API_URL } from '@/api/client';
import i18n from '@/i18n';

import { startCallService, stopCallService } from './callService';
import { nativeAudio } from './platform';
import { Emitter, type VoiceQuality, type VoiceSession } from './types';

type LK = typeof import('livekit-client');

/**
 * A development API hands out ws://localhost:7880, which only means the right machine on that
 * machine. On a phone or an emulator the media server is where the API is, so its host is used.
 */
export function reachableMediaUrl(url: string): string {
  const apiHost = /^https?:\/\/([^/:]+)/.exec(API_URL)?.[1];
  return apiHost ? url.replace(/^(wss?:\/\/)(localhost|127\.0\.0\.1)(?=[:/]|$)/, `$1${apiHost}`) : url;
}

export class LiveKitVoiceSession extends Emitter implements VoiceSession {
  readonly kind = 'livekit' as const;
  room: import('livekit-client').Room | null = null;

  constructor(private lk: LK) {
    super();
  }

  async connect(url: string, token: string): Promise<void> {
    const { Room, RoomEvent, ConnectionQuality } = this.lk;
    await nativeAudio.start();
    const room = new Room({ adaptiveStream: true, dynacast: true, audioCaptureDefaults: { noiseSuppression: true, echoCancellation: true, autoGainControl: true } });
    this.room = room;
    const quality = (q: unknown): VoiceQuality => (q === ConnectionQuality.Excellent ? 'excellent' : q === ConnectionQuality.Good ? 'good' : q === ConnectionQuality.Lost ? 'lost' : 'poor');
    const people = () => this.emit('participants', { identities: [...room.remoteParticipants.values()].map((p) => p.identity) });

    room
      .on(RoomEvent.Reconnecting, () => this.emit('reconnecting', undefined))
      .on(RoomEvent.Reconnected, () => this.emit('connected', undefined))
      .on(RoomEvent.Disconnected, (reason) => {
        void nativeAudio.stop();
        stopCallService();
        this.emit('disconnected', { reason: reason === undefined ? undefined : String(reason) });
      })
      .on(RoomEvent.ActiveSpeakersChanged, (speakers) => this.emit('activeSpeakers', { identities: speakers.map((s) => s.identity) }))
      .on(RoomEvent.ConnectionQualityChanged, (q, participant) => this.emit('quality', { quality: quality(q), local: participant.identity === room.localParticipant.identity, identity: participant.identity }))
      .on(RoomEvent.ParticipantConnected, people)
      .on(RoomEvent.ParticipantDisconnected, people);

    await room.connect(reachableMediaUrl(url), token);
    // Android: a foreground service keeps audio running with the screen locked or the app in the background.
    startCallService(i18n.t('calls:service.title'), i18n.t('calls:service.text'), i18n.t('calls:service.channel'));
    // Listeners in live rooms have no publish permission: staying silent is then expected.
    try {
      await room.localParticipant.setMicrophoneEnabled(true);
    } catch {
      // Joined without a microphone (listener, or permission denied).
    }
    this.emit('connected', undefined);
    people();
  }

  async setMuted(muted: boolean): Promise<void> {
    await this.room?.localParticipant.setMicrophoneEnabled(!muted);
  }
  async setSpeaker(on: boolean): Promise<void> {
    await nativeAudio.setSpeaker(on);
  }
  async enableVideo(on: boolean): Promise<void> {
    await this.room?.localParticipant.setCameraEnabled(on);
  }
  async disconnect(): Promise<void> {
    const room = this.room;
    this.room = null;
    stopCallService();
    await room?.disconnect();
    await nativeAudio.stop();
  }
}

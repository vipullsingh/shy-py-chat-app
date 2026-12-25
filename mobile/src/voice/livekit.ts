// LiveKit-backed session. livekit-client is loaded lazily so the app still starts when the native
// WebRTC module is missing; `platform` hides the native-only audio session calls.
import { nativeAudio } from './platform';
import { Emitter, type VoiceQuality, type VoiceSession } from './types';

type LK = typeof import('livekit-client');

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
        this.emit('disconnected', { reason: reason === undefined ? undefined : String(reason) });
      })
      .on(RoomEvent.ActiveSpeakersChanged, (speakers) => this.emit('activeSpeakers', { identities: speakers.map((s) => s.identity) }))
      .on(RoomEvent.ConnectionQualityChanged, (q, participant) => this.emit('quality', { quality: quality(q), local: participant.identity === room.localParticipant.identity, identity: participant.identity }))
      .on(RoomEvent.ParticipantConnected, people)
      .on(RoomEvent.ParticipantDisconnected, people);

    await room.connect(url, token);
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
    await room?.disconnect();
    await nativeAudio.stop();
  }
}

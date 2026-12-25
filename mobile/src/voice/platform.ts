// Web / default implementation: the browser handles audio routing and WebRTC is built in.
// The native version lives in platform.native.ts. Keep both files' exports identical.

/** Prepare WebRTC. Returns false when real calls cannot work on this runtime. */
export function setupWebRTC(): boolean {
  return typeof window !== 'undefined' && typeof (window as { RTCPeerConnection?: unknown }).RTCPeerConnection !== 'undefined';
}

export const nativeAudio = {
  async start(): Promise<void> {},
  async stop(): Promise<void> {},
  async setSpeaker(_on: boolean): Promise<void> {},
};

// Keeps a call or live room alive in the background on Android (a foreground service with an
// ongoing notification) and reports ordinary phone calls, so the call screen can show "on hold".
// On iOS only the phone-call signal exists (no service is needed). The native module is absent
// in Expo Go: every function is then a no-op.
import CallService from '../../modules/call-service';

/** Tell the system a call or live room is running, so audio survives a locked screen. */
export function startCallService(title: string, text: string, channel: string): void {
  try {
    CallService?.start(title, text, channel);
  } catch {
    // The call still works in the foreground.
  }
}

export function stopCallService(): void {
  try {
    CallService?.stop();
  } catch {
    // Not running.
  }
}

/** Calls back when the person starts or ends an ordinary phone call. Returns an unsubscribe function. */
export function onPhoneCall(handler: (active: boolean) => void): () => void {
  if (!CallService) return () => {};
  const sub = CallService.addListener('onPhoneCall', (e) => handler(e.active));
  return () => sub.remove();
}

// Web / default: nothing to keep alive and no phone calls to notice.
// The Android and iOS version is callService.native.ts. Keep both files' exports identical.

/** Tell the system a call or live room is running, so audio survives a locked screen. */
export function startCallService(_title: string, _text: string, _channel: string): void {}

export function stopCallService(): void {}

/** Calls back when the person starts or ends an ordinary phone call. Returns an unsubscribe function. */
export function onPhoneCall(_handler: (active: boolean) => void): () => void {
  return () => {};
}

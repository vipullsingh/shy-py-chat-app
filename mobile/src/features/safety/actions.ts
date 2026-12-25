// What must happen in the app after someone is blocked or unblocked (R2).
import { api } from '@/api/client';
import { qk } from '@/features/profile/shared';
import { useCall } from '@/state/call';
import { queryClient } from '@/state/query';

/** Drop the blocked person's cached content and refetch every list that could still show them. */
export function afterBlock(userId: string): void {
  // The server ends an active call with a blocked person; mirror that locally at once.
  if (useCall.getState().current?.peer.id === userId) useCall.getState().end();
  queryClient.removeQueries({ queryKey: qk.user(userId) });
  void queryClient.invalidateQueries();
}

export function afterUnblock(userId: string): void {
  void queryClient.invalidateQueries({ queryKey: qk.blocks });
  void queryClient.invalidateQueries({ queryKey: qk.user(userId) });
}

/** "Report and leave": hang up the current call. The call ends locally even when the request fails. */
export function leaveCurrentCall(): void {
  const current = useCall.getState().current;
  if (!current) return;
  void api.post(`/calls/${current.callId}/end`, { reason: 'report' }).catch(() => {});
  useCall.getState().end();
}

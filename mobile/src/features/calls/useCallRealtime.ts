// Wires every talk-request and call socket event into the stores and the react-query cache, and
// re-syncs from the API whenever the socket (re)connects. Mounted once, from MiniCallBar, which is
// on screen for the whole signed-in session.
import { useEffect } from 'react';

import { callKeys, callsApi, type Call, type CallChatEvent, type CallGameEvent, type CallGiftEvent, type CallHoldEvent, type CallRingingEvent, type CallVideoEvent, type TalkRequest } from '@/api/calls';
import i18n from '@/i18n';
import { socket } from '@/realtime/socket';
import { useCall } from '@/state/call';
import { queryClient } from '@/state/query';
import { useRequests } from '@/state/requests';
import { toast, useUI } from '@/state/ui';

import { goConnect, onCallUpdated, onChatEvent, onGameEvent, onGiftEvent, onHoldEvent, onRinging, onVideoEvent, resetCalls, syncCurrent } from './callManager';
import { useCallUI } from './store';
import { haptic, myId, toStoreRequest } from './util';

const t = (key: string, opts?: Record<string, unknown>) => i18n.t(`calls:${key}`, opts ?? {}) as string;

function onIncoming(r: TalkRequest) {
  if (r.to?.id && r.to.id !== myId()) return;
  if (r.status !== 'waiting') {
    useRequests.getState().removeIncoming(r.id);
    return;
  }
  const isNew = !useRequests.getState().incoming.some((x) => x.id === r.id);
  useRequests.getState().upsertIncoming(toStoreRequest(r, 'incoming'));
  if (isNew) haptic('light');
}

function onUpdated(r: TalkRequest) {
  const me = myId();
  const requests = useRequests.getState();
  if (r.from?.id !== me) {
    // Someone's request to me changed: still waiting → refresh the card, anything else → it goes away.
    if (r.status === 'waiting') requests.upsertIncoming(toStoreRequest(r, 'incoming'));
    else requests.removeIncoming(r.id);
    return;
  }
  if (r.status === 'waiting') {
    requests.upsertOutgoing(toStoreRequest(r, 'outgoing'));
    return;
  }
  const known = requests.outgoing.some((x) => x.id === r.id);
  requests.removeOutgoing(r.id);
  const name = r.to?.nickname ?? '';
  if (r.status === 'accepted' && r.callId) {
    // The first acceptance cancels the other requests (PRD C1).
    requests.setOutgoing([]);
    useUI.getState().closeOverlay('talk');
    if (useCall.getState().current || useCallUI.getState().phase !== 'idle') return;
    haptic('success');
    toast(t('outgoing.accepted', { name }), 'success');
    goConnect(r.callId);
  } else if (!known) {
    // Already handled here (cancelled on this device, or timed out locally).
  } else if (r.status === 'declined') toast(t('outgoing.declined', { name }));
  else if (r.status === 'expired') toast(t('outgoing.expired', { name }));
  // Closed from the other side (they took another call). Not shown when this person is the one going into a call.
  else if (r.status === 'cancelled' && !useCall.getState().current && useCallUI.getState().phase === 'idle') toast(t('outgoing.busy', { name }));
}

/** Load both request boxes and check on the current call. Runs on every socket (re)connect. */
async function resync() {
  const requests = useRequests.getState();
  const before = requests.outgoing;
  void callsApi
    .listRequests('incoming')
    .then((list) => useRequests.getState().setIncoming(list.filter((r) => r.status === 'waiting').map((r) => toStoreRequest(r, 'incoming'))))
    .catch(() => {});
  try {
    const list = await callsApi.listRequests('outgoing');
    const waiting = list.filter((r) => r.status === 'waiting');
    useRequests.getState().setOutgoing(waiting.map((r) => toStoreRequest(r, 'outgoing')));
    // A request that vanished while the socket was down may have been accepted: look for the call.
    const gone = before.filter((b) => !waiting.some((r) => r.id === b.id) && Date.parse(b.expiresAt) > Date.now() - 30_000);
    if (gone.length && !useCall.getState().current && useCallUI.getState().phase === 'idle') {
      const recent = await callsApi.history();
      const call = recent.items.find((c: Call) => c.status === 'connecting' && gone.some((g) => g.person.id === c.peer?.id));
      if (call) goConnect(call.id);
    }
  } catch {
    // Offline: the next reconnect tries again.
  }
  if (useCallUI.getState().call) void syncCurrent();
}

export function useCallRealtime(): void {
  useEffect(() => {
    const offs = [
      socket.on<TalkRequest>('request.incoming', onIncoming),
      socket.on<TalkRequest>('request.updated', onUpdated),
      socket.on<CallRingingEvent>('call.ringing', (e) => e?.call && onRinging(e.call)),
      socket.on<Call>('call.updated', (call) => call?.id && onCallUpdated(call)),
      socket.on<CallVideoEvent>('call.video', onVideoEvent),
      socket.on<CallHoldEvent>('call.hold', onHoldEvent),
      socket.on<CallGameEvent>('call.game', onGameEvent),
      socket.on<CallChatEvent>('call.chat', onChatEvent),
      socket.on<CallGiftEvent>('call.gift', onGiftEvent),
      // The in-call chat was saved into the two people's chat: show it there.
      socket.on<{ conversationId: string }>('call.chat.kept', (e) => {
        void queryClient.invalidateQueries({ queryKey: ['conversations'] });
        if (e?.conversationId) void queryClient.invalidateQueries({ queryKey: ['messages', e.conversationId] });
      }),
      socket.onStatus((status) => {
        if (status === 'open') void resync();
      }),
    ];
    void resync();
    return () => {
      offs.forEach((off) => off());
      // Signed out: nothing of the old session may linger.
      useRequests.getState().clear();
      resetCalls();
      queryClient.removeQueries({ queryKey: callKeys.history });
    };
  }, []);
}

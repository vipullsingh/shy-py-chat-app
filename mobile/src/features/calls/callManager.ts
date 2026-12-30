// The one place that owns a call's media session. It lives at module level so audio keeps running
// while the user minimises the call or moves around the app. Screens call these functions and read
// state from `useCall` (shared) and `useCallUI` (this feature). End always releases the session.
//
// Other areas start a direct ring with `startRing(userId)` (contacts who allow it, Faves).
import { router } from 'expo-router';

import { callKeys, callsApi, type Call, type CallChatEvent, type CallGameEvent, type CallGiftEvent, type CallHoldEvent, type CallJoin, type CallVideoEvent, type EndReason, type GameAction, type GameKey } from '@/api/calls';
import { ApiError, errorMessage } from '@/api/client';
import i18n from '@/i18n';
import { useCall } from '@/state/call';
import { queryClient } from '@/state/query';
import { toast, useUI } from '@/state/ui';
import { createVoiceSession, type VoiceSession } from '@/voice';
import { onPhoneCall } from '@/voice/callService';

import { LIVE_RESET, useCallUI, type EndedBy } from './store';
import { haptic, limit, myId, toPeer } from './util';

const t = (key: string, opts?: Record<string, unknown>) => i18n.t(`calls:${key}`, opts ?? {}) as string;
const ui = () => useCallUI.getState();
const set = (patch: Partial<ReturnType<typeof ui>>) => useCallUI.setState(patch);

let session: VoiceSession | null = null;
let unsubs: (() => void)[] = [];
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let aloneTimer: ReturnType<typeof setTimeout> | null = null;
let attempt = 0;
let ending = false;
let chatId = 1;

export class CallSetupError extends Error {
  constructor(public code: 'timeout' | 'cancelled' | 'media') {
    super(code);
  }
}

function clearTimers() {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (aloneTimer) clearTimeout(aloneTimer);
  reconnectTimer = null;
  aloneTimer = null;
}

/** Stop listening and disconnect the media session. Safe to call at any time. */
function release() {
  attempt += 1;
  clearTimers();
  unsubs.forEach((off) => off());
  unsubs = [];
  const s = session;
  session = null;
  if (useCall.getState().current || useCall.getState().session) useCall.getState().end(); // disconnects its session
  if (s) void s.disconnect().catch(() => {});
}

const cacheCall = (call: Call) => queryClient.setQueryData(callKeys.call(call.id), call);

/** Remember the media details of a call that is about to connect (C2 Accept, ring, accepted request). */
export function prepare(join: CallJoin, opts: { ringingOut?: boolean } = {}) {
  release();
  ending = false;
  cacheCall(join.call);
  set({ ...LIVE_RESET, phase: 'connecting', join, call: join.call, ended: null, ringing: null, ringingOut: !!opts.ringingOut });
}

/** Go to C3 for a call. Pass the CallJoin when the server already returned one. */
export function goConnect(callId: string, join?: CallJoin) {
  if (join) prepare(join);
  else if (ui().call?.id !== callId) {
    // The accepted requester: C3 fetches the media details itself (POST /calls/{id}/join).
    release();
    ending = false;
    set({ ...LIVE_RESET, phase: 'idle', join: null, call: null, ended: null });
  }
  router.push(`/call/connecting?id=${encodeURIComponent(callId)}`);
}

/** Direct ring (POST /calls/ring). Throws ApiError `ring_not_allowed`: send a talk request instead. */
export async function startRing(userId: string, type?: 'voice' | 'video') {
  const join = await callsApi.ring(userId, type);
  prepare(join, { ringingOut: true });
  router.push(`/call/connecting?id=${encodeURIComponent(join.call.id)}`);
}

/**
 * Connect the media session for C3. Resolves when audio flows both ways and the call is active.
 * Rejects with CallSetupError('timeout' | 'cancelled' | 'media').
 */
export async function openSession(join: CallJoin, timeoutMs: number): Promise<Call> {
  release();
  ending = false;
  const mine = attempt;
  const s = createVoiceSession();
  session = s;
  set({ phase: 'connecting', join, call: join.call, peerLeft: false });

  try {
    await new Promise<void>((resolve, reject) => {
      // Connected to the media server is not a call yet: the other person has to be in the room too.
      let connected = false;
      let peerHere = false;
      const timer = setTimeout(() => reject(new CallSetupError('timeout')), timeoutMs);
      const check = () => {
        if (!connected || !peerHere) return;
        clearTimeout(timer);
        resolve();
      };
      unsubs.push(
        s.on('connected', () => {
          connected = true;
          check();
        }),
        s.on('participants', ({ identities }) => {
          peerHere = identities.length > 0;
          check();
        }),
        () => clearTimeout(timer),
      );
      s.connect(join.media.url, join.media.token).catch(() => {
        clearTimeout(timer);
        reject(new CallSetupError('media'));
      });
    });
  } catch (e) {
    if (mine === attempt) {
      unsubs.forEach((off) => off());
      unsubs = [];
      session = null;
      void s.disconnect().catch(() => {});
    }
    throw mine === attempt ? e : new CallSetupError('cancelled');
  }
  if (mine !== attempt) throw new CallSetupError('cancelled');

  let call: Call = { ...join.call, status: 'active', startedAt: join.call.startedAt ?? new Date().toISOString() };
  try {
    call = await callsApi.connected(join.call.id);
  } catch (e) {
    // The other side may already have ended it. Anything else: carry on, audio is flowing.
    if (e instanceof ApiError && (e.status === 404 || e.status === 409)) {
      if (mine === attempt) release();
      throw new CallSetupError('cancelled');
    }
  }
  if (mine !== attempt) throw new CallSetupError('cancelled');
  if (call.status === 'ended') {
    release();
    throw new CallSetupError('cancelled');
  }
  activate(call, s);
  return call;
}

function activate(call: Call, s: VoiceSession) {
  unsubs.forEach((off) => off());
  const me = myId();
  unsubs = [
    s.on('activeSpeakers', ({ identities }) => {
      const peerSpeaking = identities.some((i) => i !== me);
      if (peerSpeaking !== ui().peerSpeaking) set({ peerSpeaking });
    }),
    s.on('quality', ({ quality, local }) => {
      const bad = quality === 'poor' || quality === 'lost';
      const who = local ? 'me' : 'peer';
      if (bad) set({ weak: who });
      else if (ui().weak === who) set({ weak: null });
    }),
    s.on('reconnecting', () => {
      if (ui().reconnecting) return;
      const sec = limit('reconnectSec', 20);
      set({ reconnecting: true, reconnectUntil: Date.now() + sec * 1000 });
      reconnectTimer = setTimeout(() => void end('failed'), sec * 1000);
      // Too slow for video: fall back to voice (PRD C5).
      if (ui().video === 'on') {
        toast(t('video.droppedWeak'));
        void stopVideo();
      }
    }),
    s.on('connected', () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      set({ reconnecting: false, reconnectUntil: null });
    }),
    s.on('participants', ({ identities }) => {
      if (aloneTimer) clearTimeout(aloneTimer);
      aloneTimer = null;
      // The other person vanished from the room: the server normally says why. Ask if it does not.
      if (identities.length === 0) aloneTimer = setTimeout(() => void syncCurrent(), 4000);
    }),
    s.on('disconnected', () => {
      if (ending) return;
      void syncCurrent().then((ended) => {
        if (!ended) void end('failed');
      });
    }),
    // An ordinary phone call came in and was answered: this call waits "on hold" with the
    // microphone off, and picks up where it was (muted or not) when the phone call ends.
    onPhoneCall((active) => {
      if (active === ui().held) return;
      set({ held: active });
      void callsApi.hold(call.id, active).catch(() => {}); // tells the other person; not vital
      void s.setMuted(active || !!useCall.getState().current?.muted).catch(() => {});
    }),
  ];
  cacheCall(call);
  set({ ...LIVE_RESET, phase: 'active', call, ended: null });
  if (call.peer) {
    useCall.getState().start({ callId: call.id, peer: toPeer(call.peer), startedAt: call.startedAt ? Date.parse(call.startedAt) : Date.now(), muted: false, speaker: false, topicText: call.topic?.text, minimised: false }, s);
  } else {
    useCall.getState().setSession(s);
  }
  haptic('success');
}

/** Ask the server about the current call (after a reconnect or a silent drop). true = it has ended. */
export async function syncCurrent(): Promise<boolean> {
  const cur = ui().call;
  if (!cur || ending) return false;
  try {
    const call = await callsApi.get(cur.id);
    onCallUpdated(call);
    return call.status === 'ended';
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      onCallUpdated({ ...cur, status: 'ended', endReason: 'dropped' });
      return true;
    }
    return false;
  }
}

const ratable = (call: Call) => !!call.peer && call.durationSec > limit('rateMinCallSec', 60) && !call.ratedByMe && call.endReason !== 'blocked' && call.endReason !== 'moderation';

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

/** Where to go when a call is over: C7 for calls long enough to rate, otherwise back where the user was. */
export function afterCall(call: Call, mode: 'replace' | 'push') {
  const rate = `/call/rate?id=${encodeURIComponent(call.id)}`;
  if (mode === 'replace') {
    if (ratable(call)) router.replace(rate);
    else leave();
  } else if (ratable(call)) router.push(rate);
}

function finish(call: Call, by: EndedBy) {
  cacheCall(call);
  void queryClient.invalidateQueries({ queryKey: callKeys.history });
  const onScreen = ui().screenMounted;
  set({ ...LIVE_RESET, phase: 'idle', join: null, call: null, ended: { call, by } });
  if (onScreen) return; // the call screen shows why it ended, then navigates
  if (by !== 'me') toast(t(`ended.${by}`, { name: call.peer?.nickname ?? i18n.t('common:unavailableUser') }));
  afterCall(call, 'push');
}

/** End the current call (or cancel while connecting). Always releases the media session. */
export async function end(reason: EndReason = 'hangup', opts: { navigate?: boolean } = {}): Promise<Call | null> {
  const cur = ui().call;
  if (!cur || ending) return null;
  ending = true;
  const wasActive = ui().phase === 'active';
  const startedAt = useCall.getState().current?.startedAt;
  release();
  let call: Call = { ...cur, status: 'ended', endedAt: new Date().toISOString(), durationSec: wasActive && startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0, endReason: reason === 'failed' ? 'failed' : 'hangup' };
  try {
    call = await callsApi.end(cur.id, reason);
  } catch {
    // Offline or already closed: the local copy is good enough to move on.
  }
  if (wasActive && opts.navigate !== false) finish(call, reason === 'failed' ? 'dropped' : 'me');
  else {
    cacheCall(call);
    if (wasActive) void queryClient.invalidateQueries({ queryKey: callKeys.history });
    set({ ...LIVE_RESET, phase: 'idle', join: null, call: null, ended: null });
  }
  ending = false;
  return call;
}

/** Leave C3 before the call became active (Cancel, Close after a failure, the other person left). */
export function abandon(callId: string, reason: EndReason = 'hangup') {
  const s = ui();
  if (s.phase === 'active') return;
  const gone = s.peerLeft;
  release();
  set({ ...LIVE_RESET, phase: 'idle', join: null, call: null });
  if (!gone) void callsApi.end(callId, reason).catch(() => {});
}

/** The call was closed by the other side before this device joined it. */
export function markPeerLeft() {
  release();
  set({ peerLeft: true });
}

/** "Report and leave": end the call at once, skip the rating, open R1. */
export async function endAndReport() {
  const cur = ui().call;
  if (!cur) return;
  await end('report', { navigate: false }); // the call screen leaves by itself once the call is gone
  useUI.getState().openReport({ type: 'call', id: cur.id, userId: cur.peer?.id, nickname: cur.peer?.nickname, leaveCall: true });
}

/** Forget how the last call ended (the call screen calls this when it leaves). */
export const clearEnded = () => set({ ended: null });

// ---- Socket events (wired in useCallRealtime) ------------------------------------------------

export function onCallUpdated(call: Call) {
  cacheCall(call);
  const s = ui();
  if (s.ringing?.id === call.id && call.status !== 'connecting') set({ ringing: null });
  if (s.call?.id !== call.id) {
    if (call.status === 'ended') void queryClient.invalidateQueries({ queryKey: callKeys.history });
    return;
  }
  if (call.status !== 'ended') {
    set({ call: { ...s.call, ...call } });
    return;
  }
  if (ending) return; // our own hang-up coming back
  if (s.phase === 'connecting') {
    release();
    set({ peerLeft: true, call: { ...s.call, ...call } });
    return;
  }
  release();
  const by: EndedBy = call.endReason === 'moderation' ? 'moderation' : call.endReason === 'blocked' ? 'blocked' : call.endReason === 'dropped' || call.endReason === 'failed' ? 'dropped' : 'peer';
  haptic('warning');
  finish(call, by);
}

export function onRinging(call: Call) {
  if (ui().phase !== 'idle' || useCall.getState().current) return; // busy: the server times the ring out
  cacheCall(call);
  set({ ringing: call });
  haptic('success');
}

export async function acceptRing() {
  const ring = ui().ringing;
  if (!ring) return;
  try {
    const join = await callsApi.join(ring.id);
    goConnect(ring.id, join);
  } catch (e) {
    set({ ringing: null });
    toast(e instanceof ApiError && !e.isNetwork ? t('ring.gone') : errorMessage(e, i18n.t('common:error.generic')), 'error');
  }
}

export function declineRing() {
  const ring = ui().ringing;
  if (!ring) return;
  set({ ringing: null });
  void callsApi.end(ring.id, 'hangup').catch(() => {});
}

// ---- Controls ---------------------------------------------------------------------------------

export function toggleMute() {
  const cur = useCall.getState().current;
  if (!cur) return;
  const muted = !cur.muted;
  useCall.getState().update({ muted });
  // On hold the microphone stays off; the choice is applied when the phone call ends.
  if (!ui().held) void session?.setMuted(muted).catch(() => {});
}

export function toggleSpeaker() {
  const cur = useCall.getState().current;
  if (!cur) return;
  const speaker = !cur.speaker;
  useCall.getState().update({ speaker });
  void session?.setSpeaker(speaker).catch(() => {});
}

/** The session in use, for video rendering. */
export const currentSession = (): VoiceSession | null => session;

// ---- Video (C5) -------------------------------------------------------------------------------

async function camera(on: boolean): Promise<boolean> {
  try {
    await session?.enableVideo(on);
    set({ cameraOn: on });
    return true;
  } catch {
    set({ cameraOn: false });
    if (on) toast(t('video.cameraBlocked'), 'error');
    return false;
  }
}

export const openVideoPreview = () => set({ video: 'preview' });
export const closeVideoPreview = () => ui().video === 'preview' && set({ video: 'off' });

export async function requestVideo() {
  const cur = ui().call;
  if (!cur) return;
  set({ video: 'asking' });
  try {
    await callsApi.video(cur.id, 'request');
  } catch (e) {
    set({ video: 'off' });
    toast(e instanceof ApiError && !e.isNetwork && e.code !== 'unknown' ? e.message || t('video.notYet', { minutes: Math.ceil(limit('videoMinVoiceSec', 120) / 60) }) : errorMessage(e, i18n.t('common:error.generic')), 'error');
  }
}

export async function answerVideo(accept: boolean) {
  const cur = ui().call;
  if (!cur) return;
  set({ video: accept ? 'on' : 'off' });
  try {
    await callsApi.video(cur.id, accept ? 'accept' : 'decline');
    if (accept) await camera(true);
  } catch (e) {
    set({ video: 'off' });
    toast(errorMessage(e, i18n.t('common:error.generic')), 'error');
  }
}

/** Drop back to voice for both people. */
export async function stopVideo(tellServer = true) {
  const cur = ui().call;
  set({ video: 'off' });
  await camera(false);
  if (cur && tellServer) void callsApi.video(cur.id, 'off').catch(() => {});
}

export const setCamera = (on: boolean) => camera(on);

export function onHoldEvent(e: CallHoldEvent) {
  const s = ui();
  if (s.call?.id !== e.callId || e.fromUserId === myId()) return;
  set({ peerHeld: !!e.held });
}

export function onVideoEvent(e: CallVideoEvent) {
  const s = ui();
  if (s.call?.id !== e.callId || e.fromUserId === myId()) return;
  const name = s.call.peer?.nickname ?? '';
  if (e.action === 'request') {
    // A session without video (Expo Go) says so and stays on voice, instead of showing a blank picture.
    if (session && session.kind !== 'livekit') {
      toast(t('video.unavailableHere'));
      void callsApi.video(e.callId, 'decline').catch(() => {});
      return;
    }
    set({ video: 'incoming' });
    haptic('light');
  } else if (e.action === 'accept') {
    if (s.video !== 'asking') return;
    set({ video: 'on' });
    void camera(true);
  } else if (e.action === 'decline') {
    if (s.video === 'asking') toast(t('video.declined', { name }));
    set({ video: 'off' });
  } else {
    if (s.video === 'on') toast(t('video.backToVoice'));
    void stopVideo(false);
  }
}

// ---- Games (C6) -------------------------------------------------------------------------------

export async function gameAction(action: GameAction, game?: GameKey) {
  const cur = ui().call;
  if (!cur) return;
  try {
    const res = await callsApi.game(cur.id, action, game);
    set({ game: res?.game ?? null });
  } catch (e) {
    toast(errorMessage(e, i18n.t('common:error.generic')), 'error');
  }
}

export function onGameEvent(e: CallGameEvent) {
  const s = ui();
  if (s.call?.id !== e.callId) return;
  const before = s.game;
  set({ game: e.game });
  const me = myId();
  if (e.game?.status === 'invited' && e.game.invitedBy !== me && before?.status !== 'invited') haptic('light');
  if (!e.game && before?.status === 'invited' && before.invitedBy === me) toast(t('games.declined', { name: s.call.peer?.nickname ?? '' }));
}

// ---- In-call chat (C4) ------------------------------------------------------------------------

export function setChatOpen(open: boolean) {
  set(open ? { chatOpen: true, unread: 0 } : { chatOpen: false });
}

export async function sendChat(text: string) {
  const cur = ui().call;
  const body = text.trim();
  if (!cur || !body) return;
  const id = chatId++;
  set({ chat: [...ui().chat, { id, fromMe: true, text: body, kind: 'text' }] });
  try {
    await callsApi.chat(cur.id, body);
  } catch {
    set({ chat: ui().chat.map((l) => (l.id === id ? { ...l, failed: true } : l)) });
  }
}

export function onChatEvent(e: CallChatEvent) {
  const s = ui();
  if (s.call?.id !== e.callId || e.fromUserId === myId()) return;
  set({ chat: [...s.chat, { id: chatId++, fromMe: false, text: e.text, kind: 'text' }], unread: s.chatOpen ? 0 : s.unread + 1 });
}

export function onGiftEvent(e: CallGiftEvent) {
  const s = ui();
  if (!s.call || s.phase !== 'active') return;
  const fromMe = e.from.id === myId();
  const text = fromMe ? t('chat.giftSent') : t('chat.giftReceived', { name: e.from.nickname });
  set({ chat: [...s.chat, { id: chatId++, fromMe, text: e.note ? `${text} “${e.note}”` : text, kind: 'gift', giftNoteId: !fromMe && e.note && e.id ? e.id : undefined }], unread: s.chatOpen || fromMe ? s.unread : s.unread + 1 });
  if (!fromMe) {
    haptic('success');
    toast(text, 'success');
  }
}

/** Sign-out or app teardown: drop everything without talking to the server. */
export function resetCalls() {
  release();
  ending = false;
  set({ ...LIVE_RESET, phase: 'idle', join: null, call: null, ended: null, ringing: null });
}

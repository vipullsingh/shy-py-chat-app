// C3 Connecting. Spec: docs/screens/C3.md. Design: design/screens/dark/C3-connecting.svg
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, BackHandler, Linking, View } from 'react-native';

import { callKeys, callsApi } from '@/api/calls';
import { ApiError } from '@/api/client';
import { abandon, CallSetupError, markPeerLeft, openSession } from '@/features/calls/callManager';
import { GlassCard } from '@/features/calls/parts';
import { ensureMicrophone } from '@/features/calls/permissions';
import { useCallUI } from '@/features/calls/store';
import { avatarUri, myAvatar } from '@/features/calls/util';
import { isOnline } from '@/lib/online';
import { useLimit, useMe } from '@/state/auth';
import { border, useTheme } from '@/theme';
import { Avatar, Button, Icon, Screen, Text } from '@/ui';

type Problem = 'mic' | 'offline' | 'failed';
/** How long a direct ring waits for the other person to pick up. */
const RING_TIMEOUT_MS = 45_000;

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export default function C3Connecting() {
  const { t } = useTranslation('calls');
  const { c, night } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const timeoutSec = useLimit('connectTimeoutSec', 15);
  const storeCall = useCallUI((s) => (s.call?.id === id ? s.call : null));
  const peerLeft = useCallUI((s) => s.peerLeft);
  const ringingOut = useCallUI((s) => s.ringingOut);
  const [step, setStep] = useState(0);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [run, setRun] = useState(0);
  const { data } = useQuery({ queryKey: callKeys.call(id), queryFn: () => callsApi.get(id), enabled: !!id && !storeCall });
  const call = storeCall ?? data ?? null;
  const name = call?.peer?.nickname ?? '';

  // Microphone permission, then the network, then join (PRD C3).
  useEffect(() => {
    if (!id) return;
    let alive = true;
    void (async () => {
      setProblem(null);
      setStep(0);
      if ((await ensureMicrophone()) !== 'granted') {
        if (alive) setProblem('mic');
        return;
      }
      if (!alive) return;
      setStep(1);
      if (!isOnline()) {
        setProblem('offline');
        return;
      }
      setStep(2);
      try {
        const ui = useCallUI.getState();
        // A retry needs a fresh media token: the first one may be spent.
        const join = run === 0 && ui.join?.call.id === id ? ui.join : await callsApi.join(id);
        if (!alive) return;
        const active = await openSession(join, useCallUI.getState().ringingOut ? RING_TIMEOUT_MS : timeoutSec * 1000);
        if (alive) router.replace(`/call/${active.id}`);
      } catch (e) {
        if (!alive) return;
        if (e instanceof CallSetupError && e.code === 'cancelled') return; // cancelled here, or the other person left
        if (e instanceof ApiError && !e.isNetwork && e.status >= 400 && e.status < 500) markPeerLeft();
        else setProblem('failed');
      }
    })();
    return () => {
      alive = false;
    };
  }, [id, run, timeoutSec]);

  const cancel = (reason: 'hangup' | 'failed' = 'hangup') => {
    if (id) abandon(id, reason);
    leave();
  };

  // Android back = Cancel.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (id) abandon(id, 'hangup');
      leave();
      return true;
    });
    return () => sub.remove();
  }, [id]);

  const shown: Problem | 'left' | null = peerLeft ? 'left' : problem;
  const title = shown === 'left' ? t('connecting.leftTitle', { name: name || t('connecting.they') }) : shown === 'mic' ? t('connecting.micBlockedTitle') : shown === 'offline' ? t('connecting.offlineTitle') : shown === 'failed' ? t('connecting.failedTitle') : ringingOut ? t('connecting.ringing') : t('connecting.title');
  const sub = shown === 'left' ? t('connecting.leftMessage') : shown === 'mic' ? t('connecting.micBlockedMessage') : shown === 'offline' ? t('connecting.offlineMessage') : shown === 'failed' ? t('connecting.failedMessage') : name ? t('connecting.youAnd', { name }) : '';

  const steps = [
    { done: t('connecting.micReady'), doing: t('connecting.micChecking'), bad: t('connecting.micBlocked') },
    { done: t('connecting.networkGood'), doing: t('connecting.networkChecking'), bad: t('connecting.networkBad') },
    { done: t('connecting.joined'), doing: ringingOut ? t('connecting.waitingPickup', { name }) : t('connecting.joining'), bad: t('connecting.joinFailed') },
  ];
  const failedAt = shown === 'mic' ? 0 : shown === 'offline' ? 1 : shown === 'failed' || shown === 'left' ? 2 : -1;

  const footer =
    shown === 'left' ? (
      <Button label={t('common:close')} kind="glass" onPress={() => cancel()} />
    ) : shown ? (
      <View style={{ gap: 10 }}>
        {shown === 'mic' ? <Button label={t('connecting.openSettings')} icon="settings" kind="glass" onPress={() => void Linking.openSettings().catch(() => {})} /> : null}
        <Button label={t('common:retry')} onPress={() => setRun((n) => n + 1)} />
        <Button label={t('common:close')} kind="glass" onPress={() => cancel(shown === 'failed' ? 'failed' : 'hangup')} />
      </View>
    ) : (
      <Button label={t('common:cancel')} kind="glass" onPress={() => cancel()} />
    );

  return (
    <Screen bg="night" scroll footer={footer} contentStyle={{ paddingHorizontal: 16, paddingTop: 32, flexGrow: 1 }}>
      <View style={{ alignItems: 'center', justifyContent: 'center', height: 220 }}>
        {[96, 124, 152].map((r, i) => (
          <View key={r} style={{ position: 'absolute', width: r * 2, height: r * 2, borderRadius: r, borderWidth: border.thin, borderColor: night.ink, opacity: 0.22 - i * 0.06 }} />
        ))}
        <View style={{ flexDirection: 'row' }}>
          <View style={{ borderRadius: 60, borderWidth: border.stage, borderColor: night.top }}>
            <Avatar name={me?.nickname ?? '?'} uri={myAvatar(me)} size={104} />
          </View>
          <View style={{ borderRadius: 60, borderWidth: border.stage, borderColor: night.top, marginLeft: -24, opacity: shown === 'left' ? 0.45 : 1 }}>
            <Avatar name={name || '?'} uri={avatarUri(call?.peer)} size={104} />
          </View>
        </View>
      </View>

      <Text variant="display" align="center" style={{ color: night.ink, marginTop: 20 }} accessibilityRole="header" accessibilityLiveRegion="polite">
        {title}
      </Text>
      {sub ? (
        <Text align="center" style={{ color: night.ink2, marginTop: 6 }}>
          {sub}
        </Text>
      ) : null}

      {call?.topic ? (
        <GlassCard style={{ marginTop: 24, gap: 6 }}>
          <Text variant="caption" weight="bold" style={{ color: night.ink2, letterSpacing: 0.6, textTransform: 'uppercase' }}>
            {t('call.topic')}
          </Text>
          <Text size={14} numberOfLines={3} style={{ color: night.ink }}>
            {call.topic.text}
          </Text>
        </GlassCard>
      ) : null}

      <View style={{ marginTop: 24, gap: 12, paddingHorizontal: 12 }}>
        {steps.map((s, i) => {
          const state = failedAt === i ? 'bad' : i < step || (failedAt > i && failedAt >= 0) ? 'done' : i === step && failedAt < 0 ? 'doing' : 'todo';
          return (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 24, opacity: state === 'todo' ? 0.5 : 1 }}>
              <View style={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}>
                {state === 'done' ? (
                  <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: c.good, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="check" size={14} color={night.bottom} strokeWidth={3} />
                  </View>
                ) : state === 'doing' ? (
                  <ActivityIndicator size="small" color={night.ink} />
                ) : state === 'bad' ? (
                  <Icon name="warn" size={20} color={night.ink} />
                ) : (
                  <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: border.control, borderColor: night.ink, opacity: 0.4 }} />
                )}
              </View>
              <Text size={14} weight={state === 'doing' || state === 'bad' ? 'bold' : 'medium'} style={{ flex: 1, color: state === 'doing' || state === 'bad' ? night.ink : night.ink2 }}>
                {state === 'bad' ? s.bad : state === 'done' ? s.done : s.doing}
              </Text>
            </View>
          );
        })}
      </View>
    </Screen>
  );
}

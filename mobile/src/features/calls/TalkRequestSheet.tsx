// C1 Talk request. Spec: docs/screens/C1.md. Design: design/screens/dark/C1-talk-request.svg
// Opens when useUI().talkTarget is set; close with closeOverlay('talk'). Mounted once in src/app/_layout.tsx.
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { callsApi, type TalkSource } from '@/api/calls';
import { ApiError, errorMessage } from '@/api/client';
import { useOnline } from '@/lib/online';
import { useConfig, useIsPlus, useLimit } from '@/state/auth';
import { useCall } from '@/state/call';
import { useRequests } from '@/state/requests';
import { toast, useUI, type TalkTarget } from '@/state/ui';
import { Avatar, Button, Card, Chip, Field, Icon, RatingText, Sheet, Text, type IconName } from '@/ui';

import { goConnect } from './callManager';
import { haptic, toStoreRequest } from './util';

type Problem = { icon: IconName; title: string; message?: string; action?: 'plus' | 'restricted' };

const timeOfDay = (iso: unknown, lang: string): string => {
  const d = typeof iso === 'string' ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleTimeString(lang, { hour: 'numeric', minute: '2-digit' });
  } catch {
    return d.toLocaleTimeString();
  }
};

export function TalkRequestSheet() {
  const { t } = useTranslation('calls');
  const target = useUI((s) => s.talkTarget);
  const close = () => useUI.getState().closeOverlay('talk');
  return (
    <Sheet visible={!!target} onClose={close} title={t('request.title')}>
      {target ? <Body key={`${target.userId}:${target.topicId ?? ''}`} target={target} onClose={close} /> : null}
    </Sheet>
  );
}

function Body({ target, onClose }: { target: TalkTarget; onClose: () => void }) {
  const { t, i18n } = useTranslation('calls');
  const online = useOnline();
  const isPlus = useIsPlus();
  const features = useConfig().features;
  const noteMax = useLimit('requestNoteMax', 100);
  const ttlMin = Math.round(useLimit('requestTtlSec', 120) / 60);
  const perDay = useLimit('freeRequestsPerDay', 20);
  const inCall = useCall((s) => !!s.current);
  const alreadyWaiting = useRequests((s) => s.outgoing.some((r) => r.person.id === target.userId && r.status === 'waiting'));
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  // A due "Wake me up" topic: answering starts the call at once, with no request to wait on.
  const [wake, setWake] = useState(target.source === 'wake');
  const name = target.nickname;

  const explain = (e: ApiError): Problem | null => {
    const d = e.details ?? {};
    switch (e.code) {
      case 'limit_reached': {
        const time = timeOfDay(d.resetsAt, i18n.language);
        return { icon: 'clock', title: t('request.error.limitTitle', { count: Number(d.limit) || perDay }), message: time ? t('request.error.limitMessage', { time }) : t('request.error.limitMessageNoTime'), action: d.plusRemoves && !isPlus ? 'plus' : undefined };
      }
      case 'too_many_waiting':
        return { icon: 'clock', title: t('request.error.tooManyTitle'), message: t('request.error.tooManyMessage', { count: Number(d.limit) || 3 }) };
      case 'asked_recently': {
        const time = timeOfDay(d.retryAt, i18n.language);
        return { icon: 'clock', title: t('request.error.askedTitle', { name }), message: time ? t('request.error.askedMessage', { time }) : t('request.error.askedMessageNoTime') };
      }
      case 'user_busy':
        return { icon: 'phone', title: t('request.error.busyTitle', { name }), message: t('request.error.busyMessage') };
      case 'requests_off':
        return { icon: 'moon', title: t('request.error.offTitle', { name }), message: t('request.error.offMessage') };
      case 'blocked':
      case 'not_found':
        return { icon: 'block', title: t('request.error.blockedTitle'), message: t('request.error.blockedMessage') };
      case 'restricted':
        return { icon: 'shield', title: t('request.error.restrictedTitle'), message: t('request.error.restrictedMessage'), action: 'restricted' };
      default:
        return null;
    }
  };

  const send = async () => {
    if (sending) return;
    setSending(true);
    try {
      const source: TalkSource = wake ? 'wake' : target.source === 'faves' ? 'profile' : target.source === 'wake' ? 'topic' : (target.source ?? 'profile');
      const res = await callsApi.sendRequest({ toUserId: target.userId, topicId: target.topicId, note: wake ? undefined : note.trim() || undefined, source });
      haptic('success');
      onClose();
      if (res.status === 'accepted' && res.callId) goConnect(res.callId);
      else useRequests.getState().upsertOutgoing(toStoreRequest(res, 'outgoing'));
    } catch (e) {
      if (wake && e instanceof ApiError && e.code === 'request_closed') {
        // Someone else answered first. An ordinary request is still possible.
        setWake(false);
        toast(t('request.wakeTaken', { name }));
        return;
      }
      const p = e instanceof ApiError ? explain(e) : null;
      if (p) setProblem(p);
      else toast(e instanceof ApiError && e.isNetwork ? t('common:error.network') : errorMessage(e, t('common:error.generic')), 'error');
    } finally {
      setSending(false);
    }
  };

  const shown: Problem | null = problem ?? (alreadyWaiting ? { icon: 'clock', title: t('request.error.waitingTitle', { name }), message: t('request.error.waitingMessage') } : null);
  const phrases = [t('request.phrase1'), t('request.phrase2'), t('request.phrase3')];
  // Plus is never offered during a call (PRD S1) or before the money release ships.
  const offerPlus = shown?.action === 'plus' && !inCall && features?.money !== false;

  return (
    <View style={{ gap: 14, paddingBottom: 8 }}>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Avatar name={name} uri={target.avatarUrl} size={60} />
        <Text variant="heading" size={19} weight="black" align="center">
          {name}
        </Text>
        <RatingText value={target.rating} />
      </View>

      {target.topicText ? (
        <Card tone="muted" padding={14}>
          <Text size={14} numberOfLines={3}>
            {target.topicText}
          </Text>
        </Card>
      ) : null}

      {shown ? (
        <>
          <Card tone="muted" style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }} accessibilityRole="alert">
            <Icon name={shown.icon} size={22} color="ink2" />
            <View style={{ flex: 1, gap: 4 }}>
              <Text weight="bold">{shown.title}</Text>
              {shown.message ? <Text color="ink2">{shown.message}</Text> : null}
            </View>
          </Card>
          {offerPlus ? (
            <Button
              label={t('request.error.seePlus')}
              kind="soft"
              icon="crown"
              onPress={() => {
                onClose();
                router.push('/plus?benefit=requests');
              }}
            />
          ) : null}
          {shown.action === 'restricted' ? (
            <Button
              label={t('request.error.seeWhy')}
              kind="soft"
              onPress={() => {
                onClose();
                router.push('/restricted');
              }}
            />
          ) : null}
          <Button label={t('common:close')} kind="outline" onPress={onClose} />
        </>
      ) : wake ? (
        <>
          <Text color="ink2" align="center">
            {t('request.wakeHint', { name })}
          </Text>
          <Button label={t('request.wakeCall')} icon="phone" onPress={send} loading={sending} disabled={!online} style={{ marginTop: 6 }} />
          {!online ? (
            <Text variant="caption" color="ink2" align="center">
              {t('common:offline')}
            </Text>
          ) : null}
        </>
      ) : (
        <>
          <Field label={t('request.noteLabel')} placeholder={t('request.notePlaceholder')} value={note} onChangeText={(v) => setNote(v.slice(0, noteMax))} maxLength={noteMax} counter height={48} returnKeyType="done" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {phrases.map((p) => (
              <Chip key={p} label={p} tone="soft" height={32} onPress={() => setNote(p.slice(0, noteMax))} />
            ))}
          </View>
          <Button label={t('request.send')} icon="mic" onPress={send} loading={sending} disabled={!online} style={{ marginTop: 6 }} />
          <Text variant="caption" color="ink2" align="center">
            {!online ? t('common:offline') : isPlus || features?.limits === false ? t('request.lasts', { count: ttlMin }) : t('request.lastsWithLimit', { count: ttlMin, limit: perDay })}
          </Text>
        </>
      )}
    </View>
  );
}

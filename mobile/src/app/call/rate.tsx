// C7 Rate call. Spec: docs/screens/C7.md. Design: design/screens/dark/C7-rate-call.svg
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { callKeys, callsApi } from '@/api/calls';
import { ApiError, errorMessage } from '@/api/client';
import { MessageRequestDialog } from '@/features/calls/MessageRequestDialog';
import { useCallsMeta } from '@/features/calls/parts';
import { avatarUri, haptic } from '@/features/calls/util';
import { useOnline } from '@/lib/online';
import { useConfig, useLimit } from '@/state/auth';
import { queryClient } from '@/state/query';
import { toast, useUI } from '@/state/ui';
import { Avatar, Button, Card, ChipFlow, ErrorRetry, Icon, ListGroup, ListRow, Screen, SectionLabel, Skeleton, Stars, Text, TopBar } from '@/ui';
import { useNames } from '@/features/onboarding/useMeta';

// Shown until GET /meta answers (PRD C7 launch tags).
const FALLBACK_TAGS = ['great_listener', 'funny', 'kind', 'helped_language'];

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export default function C7RateCall() {
  const { t } = useTranslation('calls');
  const names = useNames();
  const { id } = useLocalSearchParams<{ id: string }>();
  const online = useOnline();
  const features = useConfig().features;
  const minSec = useLimit('rateMinCallSec', 60);
  const { data: call, isPending, isError, refetch } = useQuery({ queryKey: callKeys.call(id), queryFn: () => callsApi.get(id), enabled: !!id });
  const { data: meta } = useCallsMeta();
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [faved, setFaved] = useState(false);
  const [messageOpen, setMessageOpen] = useState(false);
  const left = useRef(false);

  const peer = call?.peer ?? null;
  const name = peer?.nickname ?? t('common:unavailableUser');
  const skipIt = !!call && (!peer || call.durationSec <= minSec || call.ratedByMe);

  // Short calls are never rated (PRD C7): go back to where the user was.
  useEffect(() => {
    if (!skipIt || left.current) return;
    left.current = true;
    leave();
  }, [skipIt]);

  const close = () => {
    if (left.current) return;
    left.current = true;
    leave();
  };

  const submit = async () => {
    if (!call || stars === 0) return close();
    setSending(true);
    try {
      await callsApi.rate(call.id, stars, stars >= 3 ? tags : []);
      queryClient.setQueryData(callKeys.call(call.id), { ...call, ratedByMe: true });
      void queryClient.invalidateQueries({ queryKey: callKeys.history });
      haptic('success');
      toast(t('rate.thanks'), 'success');
      close();
    } catch (e) {
      if (e instanceof ApiError && !e.isNetwork && e.status < 500) close(); // already rated, or too short to rate
      else toast(e instanceof ApiError && e.isNetwork ? t('common:error.network') : errorMessage(e, t('common:error.generic')), 'error');
    } finally {
      setSending(false);
    }
  };

  const addFave = async () => {
    if (!peer) return;
    setFaved(true);
    try {
      await callsApi.addFave(peer.id);
      toast(t('call.faveAdded', { name }), 'success');
    } catch (e) {
      setFaved(false);
      toast(errorMessage(e, t('common:error.generic')), 'error');
    }
  };

  const header = <TopBar right={[{ icon: 'close', label: t('rate.skipA11y'), onPress: close }]} />;

  if (isPending || skipIt) {
    return (
      <Screen header={header} padded>
        <View style={{ alignItems: 'center', gap: 14, marginTop: 8 }} accessible accessibilityLabel={t('common:loading')}>
          <Skeleton width={84} height={84} radius={42} />
          <Skeleton width={240} height={24} />
          <Skeleton width={120} height={16} />
          <Skeleton width={260} height={40} />
        </View>
      </Screen>
    );
  }
  if (isError || !call || !peer) {
    return (
      <Screen header={header}>
        <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void refetch()} />
      </Screen>
    );
  }

  const isFave = faved || call.peerIsFave;
  const options = meta?.complimentTags?.length ? meta.complimentTags.map((x) => ({ value: x.key, label: names.complimentTag(x.key) })) : FALLBACK_TAGS.map((k) => ({ value: k, label: t(`rate.tag.${k}`) }));
  const min = Math.floor(call.durationSec / 60);
  const sec = String(Math.floor(call.durationSec % 60)).padStart(2, '0');

  return (
    <Screen
      scroll
      padded
      header={header}
      footer={
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <Icon name="lock" size={16} color="ink3" />
            <Text variant="caption" size={12.5} color="ink2" style={{ flex: 1 }}>
              {t('rate.private', { name })}
            </Text>
          </View>
          <Button label={stars === 0 ? t('rate.skip') : t('common:done')} kind={stars === 0 ? 'outline' : 'primary'} onPress={submit} loading={sending} disabled={stars > 0 && !online} />
        </View>
      }>
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Avatar name={name} uri={avatarUri(peer)} size={84} />
        <Text variant="title" size={20} align="center" accessibilityRole="header" style={{ marginTop: 6 }}>
          {t('rate.title', { name })}
        </Text>
        <Text size={14} color="ink2" align="center">
          {t('rate.length', { min, sec })}
        </Text>
        <Stars value={stars} onChange={setStars} size={40} gap={10} style={{ marginTop: 8 }} />
      </View>

      {stars > 0 && stars <= 2 ? (
        <Card tone="muted" style={{ marginTop: 20, gap: 10 }}>
          <Text weight="bold">{t('rate.wrongTitle')}</Text>
          <Text color="ink2">{t('rate.wrongMessage', { name })}</Text>
          <Button label={t('rate.reportName', { name })} icon="flag" kind="dangerSoft" height={44} onPress={() => useUI.getState().openReport({ type: 'call', id: call.id, userId: peer.id, nickname: peer.nickname })} />
        </Card>
      ) : (
        <View style={{ marginTop: 24 }}>
          <SectionLabel style={{ marginHorizontal: 0 }}>{t('rate.compliment')}</SectionLabel>
          <ChipFlow options={options} value={tags} onToggle={(v) => setTags((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]))} />
        </View>
      )}

      <ListGroup style={{ marginTop: 24 }}>
        <ListRow icon="heart" title={isFave ? t('call.inFaves') : t('call.addFave')} onPress={isFave ? undefined : addFave} disabled={!online && !isFave} chevron={false} />
        <ListRow icon="chat" title={t('rate.message')} onPress={() => setMessageOpen(true)} disabled={!online} />
        {features?.money !== false ? <ListRow icon="gift" title={t('rate.gift')} onPress={() => useUI.getState().openGift({ userId: peer.id, nickname: peer.nickname, context: 'profile' })} disabled={!online} /> : null}
        <ListRow icon="flag" title={t('common:report')} danger onPress={() => useUI.getState().openReport({ type: 'call', id: call.id, userId: peer.id, nickname: peer.nickname })} />
        <ListRow icon="block" title={t('common:block')} danger onPress={() => useUI.getState().openBlock({ userId: peer.id, nickname: peer.nickname, onBlocked: close })} />
      </ListGroup>

      <MessageRequestDialog user={messageOpen ? { id: peer.id, nickname: peer.nickname } : null} onClose={() => setMessageOpen(false)} />
    </Screen>
  );
}

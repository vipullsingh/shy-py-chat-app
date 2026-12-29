// H5 Promote topic. Spec: docs/screens/H5.md. Design: design/screens/light/H5-*.svg
// Live preview, card design, duration with its coin cost, and the balance. The cost shows on the
// button before anything is spent. Too few coins turns the button into "Get coins" (S2).
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { ApiError } from '@/api/client';
import { topicsApi } from '@/api/topics';
import { patchTopic } from '@/features/home/cache';
import { showActionError, useCoins } from '@/features/home/helpers';
import { PROMO_DESIGNS, PROMO_TONE, TopicCard, type PromoDesign } from '@/features/home/TopicCard';
import { useSlow } from '@/features/home/useSlow';
import { useOnline } from '@/lib/online';
import { useAuth, useConfig } from '@/state/auth';
import { queryClient } from '@/state/query';
import { useUI } from '@/state/ui';
import { border, useTheme } from '@/theme';
import { Button, Card, Coin, EmptyState, ErrorRetry, Icon, Screen, SectionLabel, Skeleton, Text, TopBar } from '@/ui';

type Option = { hours: number; coins: number };
// PRD defaults. The live values come from remote config (`config.promote`).
const DEFAULT_OPTIONS: Option[] = [
  { hours: 1, coins: 50 },
  { hours: 3, coins: 120 },
  { hours: 12, coins: 300 },
];
const newKey = () => `promote-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export default function H5Promote() {
  const { c } = useTheme();
  const { t } = useTranslation('home');
  const online = useOnline();
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const balance = useCoins();
  const config = useConfig();
  const fromConfig = Array.isArray(config.promote) ? (config.promote as Option[]).filter((o) => typeof o?.hours === 'number' && typeof o?.coins === 'number') : [];
  const options = fromConfig.length ? fromConfig : DEFAULT_OPTIONS;

  const topicQ = useQuery({ queryKey: ['topic', id], queryFn: () => topicsApi.get(id), enabled: !!id });
  const topic = topicQ.data;
  const slow = useSlow(topicQ.isLoading);

  const [design, setDesign] = useState<PromoDesign>('classic');
  const [hours, setHours] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per attempt: a retry after a lost answer cannot charge twice.
  const idempotencyKey = useRef(newKey());

  const picked = options.find((o) => o.hours === hours) ?? options[Math.min(1, options.length - 1)];
  const enough = balance >= picked.coins;
  const promotable = !!topic && topic.mine && topic.status === 'active';

  const promote = async () => {
    if (!topic || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await topicsApi.promote(topic.id, { hours: picked.hours, design }, idempotencyKey.current);
      idempotencyKey.current = newKey();
      patchTopic(topic.id, res.topic);
      useAuth.getState().patchMe({ coins: res.balance });
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
      void queryClient.invalidateQueries({ queryKey: ['coins'] });
      useUI.getState().toast(t('promote.done', { count: picked.hours }), 'success');
      if (router.canGoBack()) router.back();
      else router.replace(`/topic/${topic.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'insufficient_coins') {
        idempotencyKey.current = newKey();
        void useAuth.getState().refreshBootstrap();
        setError(t('promote.notEnough'));
      } else if (e instanceof ApiError && e.isNetwork) setError(t('promote.networkRetry'));
      else {
        idempotencyKey.current = newKey();
        showActionError(e, t('promote.failed'));
      }
    } finally {
      setBusy(false);
    }
  };

  if (!topic)
    return (
      <Screen header={<TopBar back title={t('promote.title')} />}>
        {topicQ.isError || slow ? (
          <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void topicQ.refetch()} />
        ) : (
          <View style={{ padding: 20, gap: 16 }}>
            <Skeleton height={160} radius={22} />
            <Skeleton height={52} radius={14} />
            <Skeleton height={80} radius={16} />
            <Skeleton height={52} radius={22} />
          </View>
        )}
      </Screen>
    );
  if (!promotable)
    return (
      <Screen header={<TopBar back title={t('promote.title')} />}>
        <EmptyState icon="megaphone" title={t('promote.cantTitle')} message={topic.mine ? t('promote.cantClosed') : t('promote.cantNotYours')} actionLabel={t('promote.newTopic')} onAction={() => router.replace('/topic/new')} />
      </Screen>
    );

  return (
    <Screen
      scroll
      padded
      header={<TopBar back title={t('promote.title')} />}
      contentStyle={{ paddingTop: 4, gap: 20 }}
      footer={
        <View style={{ gap: 8 }}>
          {error ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="polite">
              <Icon name="warn" size={18} color={c.dangerInk} />
              <Text variant="label" color="dangerInk" style={{ flex: 1 }}>
                {error}
              </Text>
            </View>
          ) : null}
          {enough ? (
            <Button icon="megaphone" label={t('promote.button', { count: picked.coins })} loading={busy} disabled={!online} onPress={() => void promote()} />
          ) : (
            <Button icon="plus" label={t('promote.getCoins')} accessibilityHint={t('promote.short', { count: picked.coins - balance })} onPress={() => router.push('/coins')} />
          )}
        </View>
      }>
      <View>
        <SectionLabel>{t('promote.preview')}</SectionLabel>
        <TopicCard topic={{ ...topic, promoted: true, promoDesign: design }} preview compact />
      </View>

      <View>
        <SectionLabel>{t('promote.design')}</SectionLabel>
        <View style={{ flexDirection: 'row', gap: 10 }} accessibilityRole="radiogroup">
          {PROMO_DESIGNS.map((d) => {
            const on = d === design;
            const tone = PROMO_TONE[d];
            const fill = tone === 'accent' ? c.accentSoft : tone === 'soft' ? c.primarySoft : tone === 'good' ? c.goodSoft : c.surface2;
            return (
              <Pressable key={d} onPress={() => setDesign(d)} accessibilityRole="radio" accessibilityLabel={t(`promote.designs.${d}`)} accessibilityState={{ selected: on }} style={{ flex: 1, height: 56, borderRadius: 14, backgroundColor: fill, borderWidth: on ? border.control : border.hairline, borderColor: on ? c.primary : c.line, padding: 10, justifyContent: 'center', gap: 6 }}>
                <View style={{ width: '55%', height: 6, borderRadius: 3, backgroundColor: c.ink3, opacity: 0.5 }} />
                <View style={{ width: '85%', height: 6, borderRadius: 3, backgroundColor: c.ink3, opacity: 0.3 }} />
                {on ? (
                  <View style={{ position: 'absolute', top: -7, right: -5, width: 22, height: 22, borderRadius: 11, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="check" size={14} color={c.primaryInk} strokeWidth={3} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      <View>
        <SectionLabel>{t('promote.duration')}</SectionLabel>
        <View style={{ flexDirection: 'row', gap: 10 }} accessibilityRole="radiogroup">
          {options.map((o) => {
            const on = o.hours === picked.hours;
            return (
              <Pressable
                key={o.hours}
                onPress={() => {
                  setHours(o.hours);
                  setError(null);
                }}
                accessibilityRole="radio"
                accessibilityLabel={`${t('promote.hours', { count: o.hours })}, ${t('promote.coins', { count: o.coins })}`}
                accessibilityState={{ selected: on }}
                style={{ flex: 1, minHeight: 84, borderRadius: 16, backgroundColor: on ? c.primarySoft : c.surface, borderWidth: on ? border.control : border.hairline, borderColor: on ? c.primary : c.line, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 8 }}>
                <Text weight="bold" color={on ? 'primaryText' : 'ink'} align="center">
                  {t('promote.hours', { count: o.hours })}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Coin size={16} />
                  <Text variant="label" weight="bold" size={14} color="ink2">
                    {o.coins}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Card padding={0} style={{ minHeight: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }} accessible accessibilityLabel={`${t('promote.balance')}: ${t('promote.coins', { count: balance })}`}>
        <Text weight="medium" style={{ flex: 1 }}>
          {t('promote.balance')}
        </Text>
        <Coin size={18} />
        <Text weight="bold">{balance.toLocaleString('en-IN')}</Text>
      </Card>
      {!enough ? (
        <Text variant="label" weight="medium" color="accentInk" style={{ marginTop: -10 }}>
          {t('promote.short', { count: picked.coins - balance })}
        </Text>
      ) : null}

      <Text variant="caption" color="ink2">
        {t('promote.rules')}
      </Text>
    </Screen>
  );
}

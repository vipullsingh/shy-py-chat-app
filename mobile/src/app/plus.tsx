// S1 ShyPy Plus. Spec: docs/screens/S1.md. Design: design/screens/light/S1-*.svg
// A modal with an always-visible Close button. Never shown during a call or a safety flow.
import { useMutation, useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform, Pressable, View } from 'react-native';

import { moneyApi, type PlusBenefit, type PlusInfo, type PlusPlan } from '@/api/money';
import { MANAGE_SUBSCRIPTION_URL, purchase, restore } from '@/features/money/store';
import { QueryGate, explain, fmtDate, fmtNum, go, qk } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { useCall } from '@/state/call';
import { toast } from '@/state/ui';
import { border, useTheme } from '@/theme';
import { Button, Card, Icon, Screen, Skeleton, Tag, Text, TopBar } from '@/ui';

// `?reason=` values other screens may send, mapped to the benefit keys of GET /plus.
const ALIAS: Record<string, string> = {
  requests: 'talkRequests',
  talk: 'talkRequests',
  talkrequests: 'talkRequests',
  carousel: 'carouselCards',
  cards: 'carouselCards',
  carouselcards: 'carouselCards',
  undo: 'carouselUndo',
  carouselundo: 'carouselUndo',
  filters: 'stateAgeFilters',
  filter: 'stateAgeFilters',
  state: 'stateAgeFilters',
  age: 'stateAgeFilters',
  stateagefilters: 'stateAgeFilters',
  visitors: 'visitors',
  visitor: 'visitors',
  private: 'privateBrowsing',
  browsing: 'privateBrowsing',
  privatebrowsing: 'privateBrowsing',
  clubs: 'clubsLed',
  club: 'clubsLed',
  clubsled: 'clubsLed',
  style: 'profileStyle',
  shape: 'profileStyle',
  profilestyle: 'profileStyle',
  coins: 'monthlyCoins',
  monthlycoins: 'monthlyCoins',
};

const inr = (n: number) => `₹${fmtNum(n)}`;
const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)' as never));
const manage = () => void Linking.openURL(Platform.OS === 'ios' ? MANAGE_SUBSCRIPTION_URL.ios : MANAGE_SUBSCRIPTION_URL.android).catch(() => {});

type Outcome = 'pending' | 'success' | 'cancelled' | 'failed' | 'restored' | 'nothing' | null;

function Hero() {
  const { t } = useTranslation('money');
  const { brandGradient, radius } = useTheme();
  return (
    <LinearGradient colors={brandGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: radius.card, padding: 20, gap: 6 }}>
      <Tag label={t('common:plus')} tone="gold" icon="crown" style={{ transform: [{ rotate: '-3deg' }] }} />
      <Text variant="display" color="#FFFFFF" accessibilityRole="header">
        {t('plus.title')}
      </Text>
      <Text color="#FFFFFF">{t('plus.tagline')}</Text>
    </LinearGradient>
  );
}

function Benefits({ benefits, highlight }: { benefits: PlusBenefit[]; highlight: string | null }) {
  const { t } = useTranslation('money');
  const { c } = useTheme();
  // Only what Plus adds, with the limit the user just hit first.
  const rows = benefits.filter((b) => b.free !== b.plus).sort((a, b) => Number(b.key === highlight) - Number(a.key === highlight));
  return (
    <View style={{ gap: 4 }}>
      {rows.map((b) => {
        const on = b.key === highlight;
        return (
          <View key={b.key} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: on ? 12 : 0, paddingVertical: on ? 12 : 6, borderRadius: 16, backgroundColor: on ? c.primarySoft : 'transparent' }}>
            <Icon name="check" size={20} color={on ? c.primaryText : c.goodInk} strokeWidth={2.6} />
            <View style={{ flex: 1, gap: 4 }}>
              {on ? <Tag label={t('plus.hitLimit')} tone="primary" /> : null}
              <Text weight={on ? 'bold' : 'medium'}>{t(`benefit.${b.key}`, { free: b.free, plus: b.plus, defaultValue: `${b.key}: ${b.plus}` })}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function PlanCard({ plan, selected, onPress }: { plan: PlusPlan; selected: boolean; onPress: () => void }) {
  const { t } = useTranslation('money');
  const { c } = useTheme();
  const months = plan.months === 1 ? t('plus.month1') : t('plus.monthsN', { n: plan.months });
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${months}, ${inr(plan.inr)}, ${t('plus.perMonth', { price: inr(plan.perMonthInr) })}${plan.best ? `, ${t('plus.best')}` : ''}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, borderWidth: selected ? border.control : border.hairline, borderColor: selected ? c.primary : c.line, backgroundColor: selected ? c.primarySoft : c.surface }}>
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: border.control, borderColor: selected ? c.primary : c.ink3, alignItems: 'center', justifyContent: 'center' }}>{selected ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.primary }} /> : null}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <Text weight="bold">{months}</Text>
          {plan.best ? <Tag label={t('plus.best')} tone="good" /> : null}
        </View>
        <Text variant="caption" color="ink2">
          {t('plus.perMonth', { price: inr(plan.perMonthInr) })}
        </Text>
      </View>
      <Text variant="heading" weight="black">
        {inr(plan.inr)}
      </Text>
    </Pressable>
  );
}

function Notice({ tone, icon, title, body }: { tone: 'good' | 'danger' | 'muted' | 'accent'; icon: 'check' | 'warn' | 'clock' | 'info'; title: string; body?: string }) {
  return (
    <Card tone={tone} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }} accessibilityLiveRegion="polite">
      <Icon name={icon} size={22} color={tone === 'danger' ? 'dangerInk' : tone === 'good' ? 'goodInk' : tone === 'accent' ? 'accentInk' : 'ink2'} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text weight="bold">{title}</Text>
        {body ? (
          <Text variant="caption" color="ink2">
            {body}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

function Links() {
  const { t } = useTranslation('money');
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 }}>
      <Button label={t('plus.terms')} kind="ghost" height={36} onPress={() => go('/settings/legal?doc=terms')} />
      <Text color="ink3">·</Text>
      <Button label={t('plus.privacy')} kind="ghost" height={36} onPress={() => go('/settings/legal?doc=privacy')} />
    </View>
  );
}

function Offer({ info, reason }: { info: PlusInfo; reason: string | null }) {
  const { t } = useTranslation('money');
  const online = useOnline();
  const plans = info.plans;
  const [productId, setProductId] = useState<string | null>((plans.find((p) => p.best) ?? plans[plans.length - 1])?.productId ?? null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [failure, setFailure] = useState('');
  const selected = plans.find((p) => p.productId === productId) ?? null;
  const subscribed = info.plan.tier === 'plus';
  const grace = info.plan.status === 'grace';
  const current = plans.find((p) => p.productId === info.plan.productId) ?? null;
  const highlight = reason ? (info.benefits.find((b) => b.key === reason)?.key ?? ALIAS[reason.toLowerCase()] ?? null) : null;

  const buy = useMutation({
    mutationFn: () => purchase(selected?.productId ?? '', 'plus'),
    onMutate: () => setOutcome(null),
    onSuccess: (res) => setOutcome(res.status),
    onError: (e) => {
      setFailure(explain(e));
      setOutcome('failed');
    },
  });
  const bringBack = useMutation({
    mutationFn: () => restore(),
    onMutate: () => setOutcome(null),
    onSuccess: (plan) => setOutcome(plan.tier === 'plus' ? 'restored' : 'nothing'),
    onError: (e) => {
      setFailure(explain(e));
      setOutcome('failed');
    },
  });
  const busy = buy.isPending || bringBack.isPending;

  const outcomeNotice =
    outcome === 'success' || outcome === 'restored' ? (
      <Notice tone="good" icon="check" title={outcome === 'restored' ? t('plus.restored') : t('plus.success')} body={t('plus.successBody')} />
    ) : outcome === 'pending' ? (
      <Notice tone="accent" icon="clock" title={t('plus.pending')} body={t('plus.pendingBody')} />
    ) : outcome === 'cancelled' ? (
      <Notice tone="muted" icon="info" title={t('plus.cancelled')} body={t('plus.cancelledBody')} />
    ) : outcome === 'nothing' ? (
      <Notice tone="muted" icon="info" title={t('plus.nothingToRestore')} />
    ) : outcome === 'failed' ? (
      <Notice tone="danger" icon="warn" title={t('plus.failed')} body={failure} />
    ) : null;

  if (subscribed) {
    return (
      <>
        <Hero />
        {outcomeNotice}
        {grace ? <Notice tone="danger" icon="warn" title={t('plus.graceTitle')} body={info.plan.renewsAt ? t('plus.graceBody', { date: fmtDate(info.plan.renewsAt) }) : t('plus.graceBodyNoDate')} /> : null}
        <Card style={{ gap: 6 }}>
          <Text variant="caption" weight="bold" color="ink2">
            {t('plus.yourPlan')}
          </Text>
          <Text variant="heading">{current ? (current.months === 1 ? t('plus.month1') : t('plus.monthsN', { n: current.months })) : t('plus.title')}</Text>
          {info.plan.renewsAt && !grace ? <Text color="ink2">{current ? t('plus.renewsOn', { date: fmtDate(info.plan.renewsAt), price: inr(current.inr) }) : t('plus.renewsOnNoPrice', { date: fmtDate(info.plan.renewsAt) })}</Text> : null}
          <Button label={grace ? t('plus.fixPayment') : t('plus.manage')} kind={grace ? 'primary' : 'outline'} height={48} onPress={manage} style={{ marginTop: 8 }} />
          <Text variant="caption" color="ink3">
            {t('plus.manageNote')}
          </Text>
        </Card>
        <Benefits benefits={info.benefits} highlight={null} />
        <Links />
      </>
    );
  }

  return (
    <>
      <Hero />
      <Benefits benefits={info.benefits} highlight={highlight} />
      <View accessibilityRole="radiogroup" style={{ gap: 10 }}>
        {plans.map((p) => (
          <PlanCard key={p.productId} plan={p} selected={p.productId === productId} onPress={() => setProductId(p.productId)} />
        ))}
      </View>
      {outcomeNotice}
      {selected ? (
        <Text variant="caption" color="ink2" align="center">
          {selected.months === 1 ? t('plus.renews1', { price: inr(selected.inr) }) : t('plus.renewsN', { price: inr(selected.inr), n: selected.months })}
        </Text>
      ) : null}
      <Button label={selected ? (outcome === 'failed' ? t('plus.tryAgain', { price: inr(selected.inr) }) : t('plus.subscribe', { price: inr(selected.inr) })) : t('plus.pickPlan')} loading={buy.isPending} disabled={!selected || !online || busy} onPress={() => buy.mutate()} />
      <Button label={t('plus.restore')} kind="ghost" height={44} full loading={bringBack.isPending} disabled={!online || busy} onPress={() => bringBack.mutate()} />
      <Links />
    </>
  );
}

export default function S1ShyPyPlus() {
  const { t } = useTranslation('money');
  const params = useLocalSearchParams<{ reason?: string }>();
  const inCall = useCall((s) => !!s.current);
  const info = useQuery({ queryKey: qk.plus, queryFn: moneyApi.plus });

  // The offer never shows during a call.
  useEffect(() => {
    if (!inCall) return;
    toast(t('plus.notDuringCall'));
    close();
  }, [inCall, t]);

  return (
    <Screen modal header={<TopBar close onBack={close} title={t('plus.title')} />} scroll contentStyle={{ paddingHorizontal: 16, paddingTop: 4, gap: 16 }}>
      <QueryGate
        query={info}
        skeleton={
          <View style={{ gap: 14 }} accessible accessibilityLabel={t('plus.loadingPrices')}>
            <Skeleton height={120} radius={22} />
            <Skeleton height={20} width="70%" />
            <Skeleton height={20} width="60%" />
            <Skeleton height={68} radius={20} />
            <Skeleton height={68} radius={20} />
            <Skeleton height={68} radius={20} />
          </View>
        }>
        {(data) => <Offer info={data} reason={params.reason ? String(params.reason) : null} />}
      </QueryGate>
    </Screen>
  );
}

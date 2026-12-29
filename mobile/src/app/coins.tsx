// S2 Coin store. Spec: docs/screens/S2.md. Design: design/screens/light/S2-*.svg
// The balance stays live through the `coins.updated` socket event (handled once in the global gift sheet).
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import type { CoinEntry } from '@/api/models';
import { moneyApi, type CoinPack, type CoinStore } from '@/api/money';
import { useGiftCatalogue } from '@/features/money/GiftArt';
import { purchase } from '@/features/money/store';
import { LoadMore, QueryGate, explain, fmtDateTime, fmtNum, qk, showError } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { useAuth, useConfig, useLimit } from '@/state/auth';
import { queryClient } from '@/state/query';
import { toast } from '@/state/ui';
import { border, useTheme } from '@/theme';
import { Button, Card, Coin, EmptyState, Field, Icon, ListGroup, ListRow, Radio, Screen, SectionLabel, Sheet, Skeleton, Tag, Text, TopBar } from '@/ui';

const inr = (n: number) => `₹${fmtNum(n)}`;
const DEFAULT_LIMIT_CHOICES = [100, 300, 500, 1000];
type Outcome = { kind: 'success'; balance: number } | { kind: 'pending' } | { kind: 'cancelled' } | { kind: 'failed'; text: string } | null;

function Balance({ store }: { store: CoinStore }) {
  const { t } = useTranslation('money');
  const { brandGradient, radius } = useTheme();
  return (
    <LinearGradient colors={brandGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: radius.card, padding: 20, gap: 4 }}>
      <Text variant="label" color="#FFFFFF">
        {t('coins.balance')}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessible accessibilityLiveRegion="polite" accessibilityLabel={t('coins.balanceLabel', { count: store.balance })}>
        <Coin size={34} />
        <Text variant="display" size={40} color="#FFFFFF">
          {fmtNum(store.balance)}
        </Text>
      </View>
      <Text variant="caption" color="#FFFFFF">
        {t('coins.neverExpire')}
      </Text>
    </LinearGradient>
  );
}

function LimitSheet({ visible, onClose, store }: { visible: boolean; onClose: () => void; store: CoinStore }) {
  const { t } = useTranslation('money');
  const online = useOnline();
  const offered = useConfig().spendLimits;
  const choices = offered?.length ? offered : DEFAULT_LIMIT_CHOICES;
  const preset = store.monthlyLimit == null || choices.includes(store.monthlyLimit);
  const [choice, setChoice] = useState<number | 'none' | 'custom'>(store.monthlyLimit == null ? 'none' : preset ? store.monthlyLimit : 'custom');
  const [custom, setCustom] = useState(preset ? '' : String(store.monthlyLimit));
  const customValue = Number(custom.replace(/\D/g, ''));
  const value = choice === 'none' ? null : choice === 'custom' ? customValue : choice;
  const valid = choice !== 'custom' || customValue > 0;

  const save = useMutation({
    mutationFn: () => moneyApi.setCoinLimit(value),
    onSuccess: () => {
      queryClient.setQueryData(qk.coins, (old: CoinStore | undefined) => (old ? { ...old, monthlyLimit: value } : old));
      toast(value == null ? t('coins.limitOff') : t('coins.limitSet', { coins: fmtNum(value) }), 'success');
      onClose();
    },
    onError: (e) => showError(e),
  });

  return (
    <Sheet visible={visible} onClose={onClose} title={t('coins.limit')} footer={<Button label={t('common:save')} loading={save.isPending} disabled={!valid || !online} onPress={() => save.mutate()} />}>
      <View style={{ gap: 4, paddingBottom: 8 }}>
        <Text variant="caption" color="ink2" style={{ marginBottom: 6 }}>
          {t('coins.limitHelp')}
        </Text>
        <View accessibilityRole="radiogroup">
          <Radio label={t('coins.noLimit')} value={choice === 'none'} onChange={() => setChoice('none')} />
          {choices.map((n) => (
            <Radio key={n} label={t('coins.amount', { coins: fmtNum(n) })} value={choice === n} onChange={() => setChoice(n)} />
          ))}
          <Radio label={t('coins.custom')} value={choice === 'custom'} onChange={() => setChoice('custom')} />
        </View>
        {choice === 'custom' ? <Field value={custom} onChangeText={setCustom} keyboardType="number-pad" maxLength={6} placeholder={t('coins.customHint')} accessibilityLabel={t('coins.custom')} /> : null}
      </View>
    </Sheet>
  );
}

function EntryRow({ entry }: { entry: CoinEntry }) {
  const { t } = useTranslation('money');
  const { c } = useTheme();
  const plus = entry.amount >= 0;
  const refunded = entry.reason === 'refund';
  const label = t(`coins.reason.${entry.reason}`, { defaultValue: entry.reason });
  const amount = `${plus ? '+' : '−'}${fmtNum(Math.abs(entry.amount))}`;
  return (
    <View accessible accessibilityLabel={`${label}${entry.note ? `, ${entry.note}` : ''}, ${amount}, ${fmtDateTime(entry.createdAt)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 16, paddingVertical: 8 }}>
      <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: plus ? c.goodSoft : c.surface2 }}>
        <Icon name={entry.reason === 'gift_sent' || entry.reason === 'gift_refund' ? 'gift' : entry.reason === 'promote' || entry.reason === 'promo_refund' ? 'megaphone' : entry.reason === 'plus_monthly' ? 'crown' : refunded ? 'undo' : 'plus'} size={18} color={plus ? c.goodInk : c.ink2} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Text weight="medium" style={{ flexShrink: 1 }}>
            {entry.note || label}
          </Text>
          {refunded ? <Tag label={t('coins.refunded')} tone="danger" /> : null}
        </View>
        <Text variant="caption" color="ink2">
          {entry.note ? `${label} · ` : ''}
          {fmtDateTime(entry.createdAt)}
        </Text>
      </View>
      <Text weight="bold" color={plus ? 'goodInk' : 'ink'}>
        {amount}
      </Text>
    </View>
  );
}

function History() {
  const { t } = useTranslation('money');
  const { c, radius } = useTheme();
  const history = useInfiniteQuery({
    queryKey: qk.coinHistory,
    queryFn: ({ pageParam }) => moneyApi.coinHistory(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const entries = history.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <View>
      <SectionLabel>{t('coins.history')}</SectionLabel>
      {history.isPending ? (
        <View style={{ gap: 10 }} accessible accessibilityLabel={t('common:loading')}>
          <Skeleton height={56} radius={16} />
          <Skeleton height={56} radius={16} />
        </View>
      ) : history.isError && !entries.length ? (
        <EmptyState icon="warn" title={t('common:error.loadTitle')} message={explain(history.error)} actionLabel={t('common:retry')} onAction={() => void history.refetch()} style={{ flex: 0, paddingVertical: 16 }} />
      ) : !entries.length ? (
        <EmptyState icon="clock" title={t('coins.historyEmpty')} message={t('coins.historyEmptyBody')} style={{ flex: 0, paddingVertical: 16 }} />
      ) : (
        <>
          <View style={{ borderRadius: radius.card, borderWidth: border.hairline, borderColor: c.line, backgroundColor: c.surface, overflow: 'hidden' }}>
            {entries.map((e, i) => (
              <View key={e.id}>
                {i ? <View style={{ height: 1, backgroundColor: c.line, marginLeft: 64 }} /> : null}
                <EntryRow entry={e} />
              </View>
            ))}
          </View>
          <LoadMore visible={!!history.hasNextPage} loading={history.isFetchingNextPage} onPress={() => void history.fetchNextPage()} />
        </>
      )}
    </View>
  );
}

function Store({ store }: { store: CoinStore }) {
  const { t } = useTranslation('money');
  const { c } = useTheme();
  const online = useOnline();
  const confirmOver = useLimit('confirmSpendOver', 500);
  const promote = useAuth((s) => (s.bootstrap?.config as { promote?: { hours: number; coins: number }[] } | undefined)?.promote);
  const gifts = useGiftCatalogue();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [limitOpen, setLimitOpen] = useState(false);

  const buy = useMutation({
    mutationFn: (pack: CoinPack) => purchase(pack.productId, 'coins'),
    onMutate: () => setOutcome(null),
    onSuccess: (res) => setOutcome(res.status === 'success' && res.kind === 'coins' ? { kind: 'success', balance: res.balance } : res.status === 'pending' ? { kind: 'pending' } : res.status === 'cancelled' ? { kind: 'cancelled' } : null),
    onError: (e) => setOutcome({ kind: 'failed', text: explain(e) }),
  });

  const paused = store.paused || store.balance < 0;
  const cheapestGift = gifts.data?.length ? Math.min(...gifts.data.map((g) => g.coins)) : null;
  const cheapestPromo = promote?.length ? Math.min(...promote.map((p) => p.coins)) : null;
  const popular = store.packs.length >= 3 ? store.packs[1]?.productId : null;

  return (
    <>
      <Balance store={store} />

      {paused ? (
        <Card tone="danger" style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }} accessibilityLiveRegion="polite">
          <Icon name="warn" size={22} color={c.dangerInk} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text weight="bold" color="dangerInk">
              {t('coins.pausedTitle')}
            </Text>
            <Text variant="caption" color="dangerInk">
              {t('coins.pausedBody')}
            </Text>
          </View>
        </Card>
      ) : null}

      {outcome ? (
        <Card tone={outcome.kind === 'success' ? 'good' : outcome.kind === 'failed' ? 'danger' : outcome.kind === 'pending' ? 'accent' : 'muted'} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }} accessibilityLiveRegion="polite">
          <Icon name={outcome.kind === 'success' ? 'check' : outcome.kind === 'failed' ? 'warn' : outcome.kind === 'pending' ? 'clock' : 'info'} size={22} color={outcome.kind === 'success' ? c.goodInk : outcome.kind === 'failed' ? c.dangerInk : c.ink2} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text weight="bold">{outcome.kind === 'success' ? t('coins.success') : outcome.kind === 'failed' ? t('coins.failed') : outcome.kind === 'pending' ? t('coins.pending') : t('coins.cancelled')}</Text>
            <Text variant="caption" color="ink2">
              {outcome.kind === 'success' ? t('coins.successBody', { coins: fmtNum(outcome.balance) }) : outcome.kind === 'failed' ? outcome.text : outcome.kind === 'pending' ? t('coins.pendingBody') : t('coins.cancelledBody')}
            </Text>
          </View>
        </Card>
      ) : null}

      <View>
        <SectionLabel>{t('coins.buy')}</SectionLabel>
        <View style={{ gap: 10 }}>
          {store.packs.map((pack) => {
            const busy = buy.isPending && buy.variables?.productId === pack.productId;
            return (
              <Pressable
                key={pack.productId}
                onPress={() => buy.mutate(pack)}
                disabled={!online || buy.isPending}
                accessibilityRole="button"
                accessibilityState={{ disabled: !online || buy.isPending, busy }}
                accessibilityLabel={t('coins.packLabel', { coins: fmtNum(pack.coins), price: inr(pack.inr) })}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 16, borderRadius: 20, borderWidth: border.hairline, borderColor: pack.productId === popular ? c.accent : c.line, backgroundColor: pack.productId === popular ? c.accentSoft : c.surface, opacity: !online || (buy.isPending && !busy) ? 0.5 : pressed ? 0.85 : 1 })}>
                <Coin size={28} />
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <Text variant="heading" weight="black">
                    {fmtNum(pack.coins)}
                  </Text>
                  {pack.productId === popular ? <Tag label={t('coins.popular')} tone="gold" style={{ transform: [{ rotate: '-2deg' }] }} /> : null}
                </View>
                <View style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Text weight="bold" color="primaryText">
                    {busy ? t('coins.buying') : inr(pack.inr)}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
        <Text variant="caption" color="ink3" style={{ marginTop: 8, marginHorizontal: 6 }}>
          {t('coins.rules')}
        </Text>
      </View>

      <ListGroup label={t('coins.ways')}>
        <ListRow icon="gift" title={t('coins.wayGift')} sub={t('coins.wayGiftSub')} value={cheapestGift != null ? t('coins.from', { coins: fmtNum(cheapestGift) }) : undefined} />
        <ListRow icon="megaphone" title={t('coins.wayPromote')} sub={t('coins.wayPromoteSub')} value={cheapestPromo != null ? t('coins.from', { coins: fmtNum(cheapestPromo) }) : undefined} />
      </ListGroup>

      <ListGroup>
        <ListRow
          icon="shield"
          title={t('coins.limit')}
          sub={store.monthlyLimit != null ? t('coins.spentOf', { spent: fmtNum(store.spentThisMonth), limit: fmtNum(store.monthlyLimit) }) : t('coins.spent', { spent: fmtNum(store.spentThisMonth) })}
          value={store.monthlyLimit != null ? t('coins.amount', { coins: fmtNum(store.monthlyLimit) }) : t('coins.noLimit')}
          onPress={() => setLimitOpen(true)}
        />
      </ListGroup>
      <Text variant="caption" color="ink3" style={{ marginTop: -8, marginHorizontal: 6 }}>
        {t('coins.confirmNote', { coins: fmtNum(confirmOver) })}
      </Text>

      <History />

      {limitOpen ? <LimitSheet visible onClose={() => setLimitOpen(false)} store={store} /> : null}
    </>
  );
}

export default function S2CoinStore() {
  const { t } = useTranslation('money');
  const store = useQuery({ queryKey: qk.coins, queryFn: moneyApi.coins });
  const refresh = () => {
    void store.refetch();
    void queryClient.invalidateQueries({ queryKey: qk.coinHistory });
  };
  return (
    <Screen header={<TopBar title={t('coins.title')} back />} scroll onRefresh={refresh} refreshing={store.isRefetching} contentStyle={{ paddingHorizontal: 16, paddingTop: 8, gap: 18 }}>
      <QueryGate
        query={store}
        skeleton={
          <View style={{ gap: 14 }} accessible accessibilityLabel={t('common:loading')}>
            <Skeleton height={128} radius={22} />
            <Skeleton height={64} radius={20} />
            <Skeleton height={64} radius={20} />
            <Skeleton height={64} radius={20} />
          </View>
        }>
        {(data) => <Store store={data} />}
      </QueryGate>
    </Screen>
  );
}

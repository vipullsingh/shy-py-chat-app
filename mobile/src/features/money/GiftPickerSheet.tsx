// S3 Gift picker. Opens when useUI().giftTarget is set; close with closeOverlay('gift').
// Mounted once in src/app/_layout.tsx, so it also keeps the coin balance live (`coins.updated`)
// and hosts the gift animation for incoming gifts.
import { useMutation, useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';

import { ApiError } from '@/api/client';
import type { Gift } from '@/api/models';
import { moneyApi } from '@/api/money';
import { explain, fmtNum, go, newIdempotencyKey, qk, useMoneyEnabled } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { useSocketEvent } from '@/realtime/socket';
import { useLimit } from '@/state/auth';
import { queryClient } from '@/state/query';
import { useUI, type GiftTarget } from '@/state/ui';
import { border, useTheme } from '@/theme';
import { Button, Chip, Coin, CoinPill, Dialog, EmptyState, ErrorRetry, Field, Sheet, Skeleton, Tag, Text } from '@/ui';

import { GiftArt } from './GiftArt';
import { GiftBurst, GiftFly } from './GiftBurst';
import { applyBalance } from './store';

export function GiftPickerSheet() {
  const target = useUI((s) => s.giftTarget);
  const enabled = useMoneyEnabled();
  useSocketEvent<{ balance: number }>('coins.updated', (data) => {
    if (typeof data?.balance === 'number') applyBalance(data.balance);
  });
  return (
    <>
      <GiftBurst />
      {target && enabled ? <GiftPicker key={`${target.userId}:${target.context}:${target.contextId ?? ''}`} target={target} /> : null}
    </>
  );
}

type Problem = 'low' | 'off' | 'paused' | 'failed';

function GiftPicker({ target }: { target: GiftTarget }) {
  const { t } = useTranslation('money');
  const { c } = useTheme();
  const online = useOnline();
  const confirmOver = useLimit('confirmSpendOver', 500);
  const close = () => useUI.getState().closeOverlay('gift');

  const picker = useQuery({ queryKey: qk.gifts(target.userId), queryFn: () => moneyApi.gifts(target.userId), staleTime: 0 });
  const [category, setCategory] = useState('all');
  const [giftId, setGiftId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [problem, setProblem] = useState<{ kind: Problem; text: string } | null>(null);
  const [sent, setSent] = useState<Gift | null>(null);
  // One idempotency key per gift, kept across retries so a lost answer cannot charge twice
  // (same rule as purchase() in ./store).
  const pendingKeys = useRef(new Map<string, string>());

  const data = picker.data;
  const wish = new Set(data?.wishlist ?? []);
  const gifts = [...(data?.gifts ?? [])].sort((a, b) => Number(wish.has(b.id)) - Number(wish.has(a.id)));
  const categories = ['all', ...(wish.size ? ['wishlist'] : []), ...Array.from(new Set(gifts.map((g) => g.category)))];
  const shown = gifts.filter((g) => category === 'all' || (category === 'wishlist' ? wish.has(g.id) : g.category === category));
  const selected = gifts.find((g) => g.id === giftId) ?? null;
  const balance = data?.balance ?? 0;
  const tooLow = !!selected && balance < selected.coins;

  const send = useMutation({
    mutationFn: (vars: { gift: Gift; confirmLarge: boolean; key: string }) => moneyApi.sendGift({ toUserId: target.userId, giftId: vars.gift.id, note: note.trim() || undefined, context: { type: target.context, id: target.contextId ?? target.userId }, confirmLarge: vars.confirmLarge || undefined }, vars.key),
    onSuccess: (res, vars) => {
      pendingKeys.current.delete(vars.gift.id);
      applyBalance(res.balance);
      queryClient.setQueryData(qk.gifts(target.userId), (old: typeof data) => (old ? { ...old, balance: res.balance } : old));
      void queryClient.invalidateQueries({ queryKey: qk.coinHistory });
      void queryClient.invalidateQueries({ queryKey: qk.user(target.userId) });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setSent(vars.gift);
    },
    onError: (e, vars) => {
      // Keep the key only when the answer was lost, so "Try again" repeats the same gift
      // instead of sending a second one. Any coded answer means the server decided, so that
      // attempt is over and the next tap is a new spend.
      if (!(e instanceof ApiError && e.isNetwork)) pendingKeys.current.delete(vars.gift.id);
      const code = e instanceof ApiError ? e.code : '';
      if (code === 'confirm_required') setConfirm(true);
      else if (code === 'insufficient_coins') setProblem({ kind: 'low', text: t('gift.low') });
      else if (code === 'gifts_off' || code === 'gifts_paused') setProblem({ kind: 'off', text: code === 'gifts_off' ? t('gift.off', { name: target.nickname }) : t('gift.pausedFor', { name: target.nickname }) });
      else if (code === 'spending_paused') setProblem({ kind: 'paused', text: t('gift.spendingPaused') });
      else if (code === 'limit_reached') setProblem({ kind: 'paused', text: t('gift.overLimit') });
      else setProblem({ kind: 'failed', text: t('gift.failed', { why: explain(e) }) });
      if (code === 'insufficient_coins') void picker.refetch();
    },
  });

  // Close on its own once the "sent" animation has played.
  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(() => useUI.getState().closeOverlay('gift'), 1900);
    return () => clearTimeout(timer);
  }, [sent]);

  const doSend = (confirmLarge: boolean) => {
    if (!selected) return;
    setProblem(null);
    setConfirm(false);
    const key = pendingKeys.current.get(selected.id) ?? newIdempotencyKey();
    pendingKeys.current.set(selected.id, key);
    send.mutate({ gift: selected, confirmLarge, key });
  };
  const onSend = () => {
    if (!selected) return;
    if (selected.coins > confirmOver) setConfirm(true);
    else doSend(false);
  };
  const getCoins = () => {
    close();
    go('/coins');
  };

  if (sent) {
    return (
      <Sheet visible onClose={close} dismissable>
        <View style={{ alignItems: 'center', gap: 16, paddingVertical: 28 }} accessible accessibilityLiveRegion="polite" accessibilityLabel={t('gift.sent', { name: target.nickname })}>
          <GiftFly gift={sent} size={120} />
          <Text variant="title" align="center">
            {t('gift.sent', { name: target.nickname })}
          </Text>
          <Text color="ink2" align="center">
            {t('gift.sentBody', { gift: sent.name })}
          </Text>
        </View>
      </Sheet>
    );
  }

  const accepts = data?.receiverAccepts !== false && problem?.kind !== 'off';

  return (
    <Sheet
      visible
      onClose={close}
      title={t('gift.title', { name: target.nickname })}
      scroll={false}
      footer={
        data && accepts ? (
          <View style={{ gap: 10 }}>
            {problem ? (
              <Text variant="caption" color="dangerInk" accessibilityLiveRegion="polite">
                {problem.text}
              </Text>
            ) : tooLow ? (
              <Text variant="caption" color="ink2" accessibilityLiveRegion="polite">
                {t('gift.low')}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ gap: 2 }}>
                <Text variant="caption" color="ink2">
                  {t('gift.balance')}
                </Text>
                <CoinPill amount={balance} />
              </View>
              <View style={{ flex: 1 }}>
                {tooLow || problem?.kind === 'low' || problem?.kind === 'paused' ? <Button label={problem?.kind === 'paused' ? t('gift.openCoins') : t('gift.getCoins')} kind="primary" onPress={getCoins} /> : <Button label={selected ? t('gift.send', { coins: fmtNum(selected.coins) }) : t('gift.pick')} icon="gift" loading={send.isPending} disabled={!selected || !online} onPress={onSend} />}
              </View>
            </View>
          </View>
        ) : undefined
      }>
      {!data ? (
        picker.isError ? (
          <ErrorRetry title={t('common:error.loadTitle')} message={explain(picker.error)} retryLabel={t('common:retry')} onRetry={() => void picker.refetch()} style={{ flex: 0, paddingVertical: 24 }} />
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingVertical: 12 }} accessible accessibilityLabel={t('common:loading')}>
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} width="22%" height={96} radius={16} />
            ))}
          </View>
        )
      ) : !accepts ? (
        <EmptyState icon="gift" title={t('gift.offTitle')} message={problem?.kind === 'off' ? problem.text : t('gift.off', { name: target.nickname })} actionLabel={t('common:close')} onAction={close} style={{ flex: 0, paddingVertical: 24 }} />
      ) : (
        <View style={{ gap: 12 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
            {categories.map((cat) => (
              <Chip key={cat} label={t(`gift.category.${cat}`, { defaultValue: cat.charAt(0).toUpperCase() + cat.slice(1) })} active={category === cat} onPress={() => setCategory(cat)} />
            ))}
          </ScrollView>

          <ScrollView style={{ maxHeight: 250 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {shown.map((g) => {
              const on = g.id === giftId;
              return (
                <Pressable
                  key={g.id}
                  onPress={() => {
                    setGiftId(g.id);
                    setProblem(null);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={t('gift.itemLabel', { gift: g.name, coins: g.coins }) + (wish.has(g.id) ? `, ${t('gift.wish')}` : '')}
                  style={{ width: '23%', flexGrow: 1, maxWidth: '31%', minHeight: 112, borderRadius: 16, borderWidth: on ? border.control : border.hairline, borderColor: on ? c.primary : c.line, backgroundColor: on ? c.primarySoft : c.surface, alignItems: 'center', justifyContent: 'center', padding: 6, gap: 4 }}>
                  {wish.has(g.id) ? <Tag label={t('gift.wish')} tone="accent" style={{ position: 'absolute', top: 4, left: 4, transform: [{ rotate: '-3deg' }] }} /> : null}
                  <GiftArt gift={g} size={44} />
                  <Text variant="caption" weight={on ? 'bold' : 'medium'} align="center" numberOfLines={2}>
                    {g.name}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Coin size={14} />
                    <Text variant="caption" weight="bold" color="accentInk">
                      {fmtNum(g.coins)}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>

          <Field placeholder={t('gift.note')} value={note} onChangeText={setNote} maxLength={80} counter height={48} />
          <Text variant="caption" color="ink3">
            {t('gift.noCash')}
          </Text>
        </View>
      )}
      <Dialog
        visible={confirm}
        onClose={() => setConfirm(false)}
        top={<GiftArt gift={selected} size={64} />}
        title={t('gift.confirmTitle')}
        message={selected ? t('gift.confirmBody', { gift: selected.name, coins: fmtNum(selected.coins), name: target.nickname }) : undefined}
        actions={
          <>
            <Button label={selected ? t('gift.send', { coins: fmtNum(selected.coins) }) : t('common:send')} onPress={() => doSend(true)} />
            <Button label={t('common:cancel')} kind="outline" onPress={() => setConfirm(false)} />
          </>
        }
      />
    </Sheet>
  );
}

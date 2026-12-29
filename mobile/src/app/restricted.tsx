// R3 Restriction and appeal. Spec: docs/screens/R3.md. Design: design/screens/light/R3-*.svg
// A banned account is locked to this screen but can still delete the account, download data,
// manage a subscription and contact support (see src/lib/gate.ts).
import { useMutation, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Restriction } from '@/api/models';
import { safetyApi } from '@/api/safety';
import { QueryGate, explain, fmtDate, fmtDateTime, go, qk, useMoneyEnabled } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { useSocketEvent } from '@/realtime/socket';
import { useAuth, useLimit } from '@/state/auth';
import { queryClient } from '@/state/query';
import { toast } from '@/state/ui';
import { useTheme } from '@/theme';
import { Button, Card, EmptyState, Field, Icon, ListGroup, ListRow, Screen, SectionLabel, Sheet, Skeleton, Tag, Text, TopBar } from '@/ui';

const home = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)' as never));

function useTitle(r: Restriction): string {
  const { t } = useTranslation('safety');
  if (r.level === 'limit') return r.features?.length === 1 ? t(`r3.title.limit_${r.features[0]}`) : t('r3.title.limit');
  return t(`r3.title.${r.level}`);
}

function Block({ label, children }: { label: string; children: string }) {
  return (
    <View>
      <SectionLabel>{label}</SectionLabel>
      <Card padding={14}>
        <Text weight="medium">{children}</Text>
      </Card>
    </View>
  );
}

function AppealSheet({ restriction, visible, onClose }: { restriction: Restriction; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation('safety');
  const online = useOnline();
  const max = useLimit('appealMax', 1000);
  const days = useLimit('appealDecisionDays', 3);
  const [text, setText] = useState('');
  const send = useMutation({
    mutationFn: () => safetyApi.appeal(restriction.id, text.trim()),
    onSuccess: (next) => {
      queryClient.setQueryData(qk.restriction, (old: Restriction | null | undefined) => (next && typeof next === 'object' ? next : old ? { ...old, appeal: { status: 'pending' as const, text: text.trim() } } : old));
      void queryClient.invalidateQueries({ queryKey: qk.restriction });
      toast(t('r3.appealSent'), 'success');
      onClose();
    },
  });
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('r3.appeal')}
      footer={
        <View style={{ gap: 8 }}>
          {send.isError ? (
            <Text variant="caption" color="dangerInk" accessibilityLiveRegion="polite">
              {explain(send.error)}
            </Text>
          ) : null}
          <Button label={t('r3.appealSend')} icon="send" loading={send.isPending} disabled={text.trim().length < 10 || !online} onPress={() => send.mutate()} />
        </View>
      }>
      <View style={{ gap: 12, paddingBottom: 8 }}>
        <Text color="ink2">{t('r3.appealHelp', { days })}</Text>
        <Field placeholder={t('r3.appealHint')} value={text} onChangeText={setText} multiline maxLength={max} counter height={160} autoFocus />
      </View>
    </Sheet>
  );
}

function Details({ r }: { r: Restriction }) {
  const { t } = useTranslation('safety');
  const { c } = useTheme();
  const money = useMoneyEnabled();
  const days = useLimit('appealDecisionDays', 3);
  const [appealOpen, setAppealOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const title = useTitle(r);
  const banned = r.level === 'ban';
  const appeal = r.appeal ?? { status: 'none' as const };
  const lengthDays = r.endsAt ? Math.max(1, Math.round((new Date(r.endsAt).getTime() - new Date(r.startsAt).getTime()) / 86_400_000)) : null;
  const action = r.level === 'warning' ? t('r3.action.warning') : banned ? t('r3.action.ban') : lengthDays ? t('r3.action.days', { what: title, days: lengthDays }) : title;

  return (
    <View style={{ gap: 18 }}>
      <View style={{ gap: 10 }}>
        <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.dangerSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={r.level === 'warning' ? 'warn' : 'shield'} size={28} color={c.dangerInk} />
        </View>
        <Text variant="display" accessibilityRole="header">
          {title}
        </Text>
        <Text color="ink2">{t(`r3.intro.${r.level}`)}</Text>
      </View>

      <Block label={t('r3.actionTaken')}>{action}</Block>
      <Block label={t('r3.rule')}>{r.rule || r.reason}</Block>
      {r.reason && r.rule && r.reason !== r.rule ? <Block label={t('r3.reason')}>{r.reason}</Block> : null}
      {r.content ? <Block label={t('r3.content')}>{r.content}</Block> : null}
      <Block label={t('r3.ends')}>{r.endsAt ? fmtDateTime(r.endsAt) : r.level === 'warning' ? t('r3.endsWarning') : t('r3.endsNever')}</Block>

      {appeal.status === 'none' ? (
        <Text variant="caption" color="ink2">
          {t('r3.appealRule', { days })}
        </Text>
      ) : (
        <Card tone={appeal.status === 'overturned' ? 'good' : 'muted'} style={{ gap: 8 }} accessibilityLiveRegion="polite">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Text weight="bold">{t('r3.yourAppeal')}</Text>
            <Tag label={t(`r3.status.${appeal.status}`)} tone={appeal.status === 'overturned' ? 'good' : appeal.status === 'upheld' ? 'danger' : 'accent'} icon={appeal.status === 'pending' ? 'clock' : appeal.status === 'overturned' ? 'check' : 'close'} />
          </View>
          {appeal.text ? (
            <Text variant="label" weight="regular" color="ink2">
              {appeal.text}
            </Text>
          ) : null}
          {appeal.status === 'pending' ? (
            <Text variant="caption" color="ink2">
              {t('r3.pendingNote', { days })}
            </Text>
          ) : null}
          {appeal.reply ? (
            <View style={{ gap: 2 }}>
              <Text variant="caption" weight="bold" color="ink2">
                {appeal.decidedAt ? t('r3.replyOn', { date: fmtDate(appeal.decidedAt) }) : t('r3.reply')}
              </Text>
              <Text>{appeal.reply}</Text>
            </View>
          ) : null}
        </Card>
      )}

      <View style={{ gap: 10 }}>
        {appeal.status === 'none' ? <Button label={t('r3.appeal')} onPress={() => setAppealOpen(true)} /> : null}
        <Button label={t('r3.rules')} kind="outline" icon="book" onPress={() => go('/settings/legal?doc=rules')} />
        <Button label={t('r3.contact')} kind="outline" icon="mail" onPress={() => go('/settings/contact')} />
      </View>

      {banned ? (
        <ListGroup label={t('r3.still')}>
          <ListRow icon="download" title={t('r3.download')} onPress={() => go('/settings/account')} />
          {money ? <ListRow icon="crown" title={t('r3.subscription')} onPress={() => go('/plus')} /> : null}
          <ListRow icon="trash" title={t('r3.delete')} danger onPress={() => go('/settings/account')} />
          <ListRow
            icon="logout"
            title={t('r3.logout')}
            chevron={false}
            disabled={loggingOut}
            onPress={() => {
              setLoggingOut(true);
              void useAuth.getState().signOut({ remote: true });
            }}
          />
        </ListGroup>
      ) : null}

      <AppealSheet restriction={r} visible={appealOpen} onClose={() => setAppealOpen(false)} />
    </View>
  );
}

export default function R3RestrictionAndAppeal() {
  const { t } = useTranslation('safety');
  const banned = useAuth((s) => s.bootstrap?.restriction?.level === 'ban');
  const restriction = useQuery({ queryKey: qk.restriction, queryFn: safetyApi.restriction });

  useSocketEvent<Restriction>('restriction.applied', (r) => {
    if (r?.id) queryClient.setQueryData(qk.restriction, r);
  });

  const refresh = () => {
    void restriction.refetch();
    void useAuth.getState().refreshBootstrap();
  };

  return (
    <Screen header={banned ? <View style={{ height: 12 }} /> : <TopBar back onBack={home} />} scroll onRefresh={refresh} refreshing={restriction.isRefetching} contentStyle={{ paddingHorizontal: 16, paddingTop: 8 }}>
      <QueryGate
        query={restriction}
        skeleton={
          <View style={{ gap: 14 }} accessible accessibilityLabel={t('common:loading')}>
            <Skeleton width={56} height={56} radius={28} />
            <Skeleton width="70%" height={30} />
            <Skeleton height={60} radius={22} />
            <Skeleton height={60} radius={22} />
            <Skeleton height={60} radius={22} />
          </View>
        }>
        {(r) => (r ? <Details r={r} /> : <EmptyState icon="check" title={t('r3.none')} message={t('r3.noneBody')} actionLabel={t('r3.goHome')} onAction={home} style={{ flex: 0, paddingVertical: 48 }} />)}
      </QueryGate>
    </Screen>
  );
}

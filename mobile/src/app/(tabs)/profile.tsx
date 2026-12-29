// P1 My profile. Spec: docs/screens/P1.md. Design: design/screens/light/P1-*.svg
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Me } from '@/api/models';
import { ChipSection, GiftsReceived, LanguageChips, ProfileHero, Stats, TopicsAndClubs, shareProfile, useRatingStat } from '@/features/profile/ProfileParts';
import { QueryGate, fmtNum, go, openPlus, qk, useMeQuery, useMoneyEnabled } from '@/features/profile/shared';
import { useTabBarSpace } from '@/lib/layout';
import { useCall } from '@/state/call';
import { Button, Card, Icon, ListGroup, ListRow, Screen, Skeleton, Text, TopBar } from '@/ui';
import { useNames } from '@/features/onboarding/useMeta';

const CHECKLIST_ICON = { avatar: 'user', bio: 'edit', interests: 'sparkle', state: 'globe', photos: 'image' } as const;

function ProfileSkeleton() {
  const { t } = useTranslation();
  return (
    <View accessible accessibilityLabel={t('common:loading')} style={{ gap: 16 }}>
      <Skeleton height={104} radius={0} />
      <View style={{ paddingHorizontal: 16, gap: 14 }}>
        <Skeleton width={88} height={88} radius={44} style={{ marginTop: -60 }} />
        <Skeleton width="55%" height={24} />
        <Skeleton height={64} radius={22} />
        <Skeleton height={48} radius={12} />
        <Skeleton height={220} radius={22} />
      </View>
    </View>
  );
}

function Checklist({ items }: { items: Me['profileChecklist'] }) {
  const { t } = useTranslation('profile');
  const left = items.filter((i) => !i.done);
  if (!left.length) return null;
  return (
    <Card tone="soft" style={{ marginHorizontal: 20, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text weight="bold" style={{ flex: 1 }} accessibilityRole="header">
          {t('p1.checklistTitle')}
        </Text>
        <Text variant="label" color="primaryText">
          {t('p1.checklistProgress', { done: items.length - left.length, total: items.length })}
        </Text>
      </View>
      {left.map((item) => (
        <View key={item.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Icon name={CHECKLIST_ICON[item.key as keyof typeof CHECKLIST_ICON] ?? 'check'} size={18} color="primaryText" />
          <Text variant="label" weight="medium" style={{ flex: 1 }}>
            {t(`p1.checklist.${item.key}`, { defaultValue: item.key })}
          </Text>
        </View>
      ))}
      <Button label={t('p1.checklistAction')} kind="primary" height={44} full onPress={() => go('/profile/edit')} />
    </Card>
  );
}

function MyProfile({ me }: { me: Me }) {
  const { t } = useTranslation('profile');
  const names = useNames();
  const money = useMoneyEnabled();
  const inCall = useCall((s) => !!s.current);
  const rating = useRatingStat(me.rating);
  const shortId = me.shortId ? me.shortId.replace(/(\d{4})(?=\d)/g, '$1 ') : '';
  const incomplete = me.profileChecklist?.some((i) => !i.done);
  const plusValue = me.plan.status === 'grace' ? t('p1.plusGrace') : me.plan.tier === 'plus' ? t('p1.plusActive') : t('p1.plusFree');

  return (
    <View style={{ gap: 18 }}>
      <ProfileHero
        user={me}
        shape={me.avatarShape}
        color={me.profileColor}
        lines={[shortId ? t('p1.id', { id: shortId }) : null, me.stateRaw, me.age != null ? String(me.age) : null]}
        // The checklist card carries the main action while the profile is incomplete.
        action={<Button label={t('p1.edit')} kind={incomplete ? 'outline' : 'soft'} icon="edit" height={40} onPress={() => go('/profile/edit')} />}
      />

      <Checklist items={me.profileChecklist ?? []} />

      <Stats items={[rating, { label: t('stat.calls'), value: fmtNum(me.callCount ?? 0), onPress: () => go('/call/history') }, { label: t('stat.faves'), value: fmtNum(me.favesCount), onPress: () => go('/faves') }]} />

      <View style={{ paddingHorizontal: 16, gap: 14 }}>
        {me.bio ? <Text>{me.bio}</Text> : <Text color="ink3">{t('p1.noBio')}</Text>}
        <LanguageChips languages={me.languages} />
        <ChipSection items={me.interests.map(names.interest)} />
      </View>

      <ListGroup style={{ marginHorizontal: 20 }}>
        <ListRow icon="heart" title={t('p1.faves')} value={fmtNum(me.favesCount)} onPress={() => go('/faves')} />
        <ListRow icon="eye" title={t('p1.visitors')} value={fmtNum(me.visitorsCount)} tag={me.newVisitors ? t('common:new') : undefined} tagTone="primary" onPress={() => go('/visitors')} />
        <ListRow icon="clock" title={t('p1.history')} onPress={() => go('/call/history')} />
        {money ? <ListRow icon="gift" title={t('p1.coins')} value={fmtNum(me.coins)} onPress={() => go('/coins')} /> : null}
        {money ? <ListRow icon="crown" title={t('p1.plus')} value={plusValue} disabled={inCall} onPress={() => openPlus()} /> : null}
        <ListRow icon="share" title={t('p1.share')} onPress={() => void shareProfile(me.id, t('share.mine', { name: me.nickname }))} />
      </ListGroup>

      <GiftsReceived gifts={me.gifts ?? []} mine />

      <TopicsAndClubs />
    </View>
  );
}

export default function P1MyProfile() {
  const tabSpace = useTabBarSpace();
  const { t } = useTranslation('profile');
  const client = useQueryClient();
  const me = useMeQuery();
  const refresh = () => {
    void me.refetch();
    void client.invalidateQueries({ queryKey: qk.myTopics });
    void client.invalidateQueries({ queryKey: qk.myClubs });
  };
  return (
    <Screen edges={['top']} scroll onRefresh={refresh} refreshing={me.isRefetching} contentStyle={{ paddingBottom: tabSpace + 24 }} header={<TopBar title={t('p1.title')} large right={[{ icon: 'settings', label: t('p1.settings'), onPress: () => go('/settings') }]} />}>
      <QueryGate query={me} skeleton={<ProfileSkeleton />}>
        {(data) => <MyProfile me={data} />}
      </QueryGate>
    </Screen>
  );
}

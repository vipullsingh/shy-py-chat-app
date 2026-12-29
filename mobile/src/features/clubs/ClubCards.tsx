// Club cards for K1: the "Live now" tile, the "My clubs" row and the Discover card.
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import type { ClubBrief } from '@/api/models';
import { compact } from '@/features/chats/format';
import { languageName, useMeta } from '@/features/onboarding/useMeta';
import { border, useTheme } from '@/theme';
import { Button, Card, Cover, Icon, Tag, Text } from '@/ui';

import { categoryIcon, isKnownFull } from './data';

export function LiveBadge({ listeners }: { listeners?: number }) {
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} accessible accessibilityLabel={listeners === undefined ? t('live.badge') : t('live.listeningA11y', { count: listeners })}>
      <Tag label={t('live.badge')} tone="danger" />
      {listeners === undefined ? null : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 20, paddingHorizontal: 7, borderRadius: 10, backgroundColor: c.surface }}>
          <Icon name="users" size={12} color={c.ink2} />
          <Text variant="micro" weight="bold" color="ink2">
            {compact(listeners)}
          </Text>
        </View>
      )}
    </View>
  );
}

export function LiveTile({ club, onPress }: { club: ClubBrief; onPress: () => void }) {
  const { t } = useTranslation('clubs');
  return (
    <Card padding={6} onPress={onPress} accessibilityLabel={t('live.tileA11y', { name: club.name, room: club.live?.title ?? '', count: club.live?.listeners ?? 0 })} style={{ width: 156 }}>
      <View>
        <Cover seed={club.name} uri={club.coverUrl} height={78} radius={14} icon={categoryIcon(club.category)} />
        <View style={{ position: 'absolute', top: 6, left: 6, right: 6, transform: [{ rotate: '-2deg' }] }}>
          <LiveBadge listeners={club.live?.listeners ?? 0} />
        </View>
      </View>
      <View style={{ paddingHorizontal: 4, paddingTop: 8, paddingBottom: 6, gap: 2 }}>
        <Text weight="bold" size={14} numberOfLines={1}>
          {club.name}
        </Text>
        <Text variant="caption" color="ink2" numberOfLines={1}>
          {club.live?.title ?? ''}
        </Text>
      </View>
    </Card>
  );
}

export function MyClubRow({ club, onPress, onLongPress }: { club: ClubBrief; onPress: () => void; onLongPress: () => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={[club.name, club.live ? t('live.nowA11y', { title: club.live.title }) : '', club.muted ? t('card.muted') : '', t('card.open')].filter(Boolean).join(', ')}
      accessibilityHint={t('card.longPressHint')}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, borderRadius: 22, borderWidth: border.hairline, borderColor: c.line, backgroundColor: c.surface, paddingHorizontal: 10, paddingVertical: 10, opacity: pressed ? 0.85 : 1 })}>
      <Cover seed={club.name} uri={club.coverUrl} width={44} height={44} radius={12} icon={categoryIcon(club.category)} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>
            {club.name}
          </Text>
          {club.live ? <Tag label={t('live.badge')} tone="danger" /> : null}
          {club.muted ? <Icon name="moon" size={14} color={c.ink3} /> : null}
        </View>
        <Text size={12.5} color="ink2" numberOfLines={1}>
          {club.live ? t('live.rowSub', { title: club.live.title, count: club.live.listeners }) : club.description}
        </Text>
      </View>
      <View pointerEvents="none">
        <Button label={t('card.open')} kind="soft" height={32} />
      </View>
    </Pressable>
  );
}

export function DiscoverCard({ club, onPress, onJoin, joining, disabled }: { club: ClubBrief; onPress: () => void; onJoin: () => void; joining?: boolean; disabled?: boolean }) {
  const { t } = useTranslation('clubs');
  const meta = useMeta().data;
  const full = !!club.full || isKnownFull(club.id);
  let action;
  if (club.myStatus === 'member') action = <Button label={t('card.open')} kind="soft" height={34} onPress={onPress} />;
  else if (club.myStatus === 'requested') action = <Tag label={t('card.requestSent')} tone="muted" icon="clock" />;
  else if (club.myStatus === 'banned') action = <Tag label={t('card.notAvailable')} tone="muted" icon="block" />;
  else if (full) action = <Tag label={t('card.full')} tone="muted" icon="users" />;
  else if (club.access === 'private') action = <Tag label={t('card.inviteOnly')} tone="muted" icon="lock" />;
  else action = <Button label={club.access === 'request' ? t('card.request') : t('card.join')} kind={club.access === 'request' ? 'outline' : 'primary'} height={34} onPress={onJoin} loading={joining} disabled={disabled} accessibilityLabel={club.access === 'request' ? t('card.requestA11y', { name: club.name }) : t('card.joinA11y', { name: club.name })} />;
  return (
    <Card padding={12} onPress={onPress} accessibilityLabel={t('card.a11y', { name: club.name, description: club.description, count: club.memberCount })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Cover seed={club.name} uri={club.coverUrl} width={64} height={64} radius={14} icon={categoryIcon(club.category)} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text weight="bold" numberOfLines={1}>
            {club.name}
          </Text>
          <Text size={12.5} color="ink2" numberOfLines={1}>
            {club.description}
          </Text>
          <Text variant="caption" color="ink3" numberOfLines={1}>
            {t('card.meta', { language: languageName(meta, club.language), members: compact(club.memberCount), count: club.memberCount })}
          </Text>
          {club.live ? <LiveBadge listeners={club.live.listeners} /> : null}
        </View>
        {action}
      </View>
    </Card>
  );
}

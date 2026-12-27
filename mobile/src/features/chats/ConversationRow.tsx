// One row of the chat list (M1) and the request card.
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import type { Conversation, Message } from '@/api/models';
import { useTheme } from '@/theme';
import { Avatar, Button, Card, Icon, RatingText, Tag, Text, type IconName } from '@/ui';

import { useIsTyping } from './data';
import { avatarUri, dayLabel, mmss } from './format';
import { useNames } from '@/features/onboarding/useMeta';

/** Icon + text shown for the last message of a chat. */
export function usePreview(): (m: Message | null) => { icon?: IconName; text: string } {
  const { t } = useTranslation('chats');
  return (m) => {
    if (!m) return { text: t('preview.none') };
    if (m.status === 'deleted') return { icon: 'block', text: t('message.deleted') };
    const you = m.fromMe ? t('preview.you') : '';
    switch (m.kind) {
      case 'voice':
        return { icon: 'mic', text: `${you}${t('preview.voice', { time: mmss(m.durationSec ?? 0) })}` };
      case 'photo':
        return { icon: 'image', text: `${you}${t('preview.photo')}` };
      case 'sticker':
        return { icon: 'smile', text: `${you}${t('preview.sticker')}` };
      case 'gift':
        return { icon: 'gift', text: m.fromMe ? t('preview.giftSent') : t('preview.giftGot') };
      case 'system':
        return { icon: 'phone', text: m.text ?? '' };
      default:
        return { text: `${you}${m.text ?? ''}` };
    }
  };
}

export function ConversationRow({ conv, onPress, onLongPress }: { conv: Conversation; onPress: () => void; onLongPress: () => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  const typing = useIsTyping(conv.id);
  const preview = usePreview()(conv.lastMessage);
  const name = conv.peer?.nickname ?? t('common:unavailableUser');
  const unread = conv.unread > 0;
  const color = typing ? c.primaryText : unread ? c.ink : c.ink2;
  const time = conv.lastMessage ? dayLabel(conv.lastMessage.createdAt, true) : dayLabel(conv.updatedAt, true);
  const a11y = [name, conv.peer?.online ? t('row.online') : '', typing ? t('typing.short') : preview.text, time, unread ? t('row.unread', { count: conv.unread }) : '', conv.pinned ? t('row.pinned') : '', conv.muted ? t('row.muted') : ''].filter(Boolean).join(', ');
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={350} accessibilityRole="button" accessibilityLabel={a11y} accessibilityHint={t('row.hint')} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingHorizontal: 20, paddingVertical: 8, backgroundColor: pressed ? c.surface2 : 'transparent' })}>
      <Avatar name={name} uri={avatarUri(conv.peer)} size={48} online={!!conv.peer?.online} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>
            {name}
          </Text>
          {conv.pinned ? <Icon name="pinned" size={15} color={c.ink3} /> : null}
          {conv.muted ? <Icon name="moon" size={14} color={c.ink3} /> : null}
          <View style={{ flex: 1 }} />
          <Text variant="caption" weight={unread ? 'semibold' : 'regular'} color={unread ? 'primaryText' : 'ink3'}>
            {time}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          {!typing && preview.icon ? <Icon name={preview.icon} size={15} color={color} /> : null}
          <Text size={13.5} weight={unread ? 'semibold' : 'regular'} numberOfLines={1} style={{ flex: 1, color }}>
            {typing ? t('typing.short') : preview.text}
          </Text>
          {unread ? (
            <View style={{ minWidth: 22, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
              <Text variant="micro" weight="bold" allowFontScaling={false} style={{ color: c.primaryInk }}>
                {conv.unread > 99 ? '99+' : conv.unread}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

/** A message request: who it is from, their one message, and the three answers. */
export function RequestCard({ conv, busy, disabled, onProfile, onAccept, onDecline, onReport, onBlock, onOpen }: { conv: Conversation; busy?: boolean; disabled?: boolean; onProfile: () => void; onAccept: () => void; onDecline: () => void; onReport: () => void; onBlock: () => void; onOpen: () => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  const names = useNames();
  const peer = conv.peer;
  const name = peer?.nickname ?? t('common:unavailableUser');
  return (
    <Card style={{ gap: 12 }}>
      <Pressable onPress={onProfile} disabled={!peer} accessibilityRole="button" accessibilityLabel={t('request.viewProfile', { name })} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
        <Avatar name={name} uri={avatarUri(peer)} size={44} online={!!peer?.online} />
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>
              {name}
            </Text>
            {peer?.plus ? <Tag label={t('common:plus')} tone="gold" /> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {peer ? <RatingText value={peer.rating} /> : null}
            {peer?.state ? (
              <Text variant="caption" color="ink2" numberOfLines={1} style={{ flexShrink: 1 }}>
                {names.state(peer.state)}
              </Text>
            ) : null}
          </View>
        </View>
        <Text variant="caption" color="ink3">
          {dayLabel(conv.updatedAt, true)}
        </Text>
        {peer ? <Icon name="chev" size={18} color={c.ink3} /> : null}
      </Pressable>
      {conv.lastMessage?.text ? (
        <View style={{ borderRadius: 14, backgroundColor: c.surface2, paddingHorizontal: 14, paddingVertical: 10 }}>
          <Text size={14} numberOfLines={4}>
            {conv.lastMessage.text}
          </Text>
        </View>
      ) : null}
      {conv.requestFromMe ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Tag label={t('request.waiting')} tone="muted" icon="clock" />
          <View style={{ flex: 1 }} />
          <Button label={t('request.open')} kind="soft" height={36} onPress={onOpen} />
        </View>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Button label={t('common:accept')} icon="check" height={36} onPress={onAccept} loading={busy} disabled={disabled} />
          <Button label={t('common:decline')} kind="outline" height={36} onPress={onDecline} disabled={busy || disabled} />
          <View style={{ flex: 1 }} />
          <Button label={t('common:report')} kind="dangerSoft" icon="flag" height={36} onPress={onReport} disabled={!peer} />
          <Button label={t('common:block')} kind="outline" icon="block" height={36} onPress={onBlock} disabled={!peer} />
        </View>
      )}
    </Card>
  );
}

// One message in a private chat (M2), including the optimistic "sending" and "failed" forms.
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import type { Message } from '@/api/models';
import { border, useTheme } from '@/theme';
import { Icon, Text } from '@/ui';

import { clockTime } from './format';
import { PhotoBubble, ReplyQuote, RichText, StickerView } from './MessageParts';
import { VoiceNote } from './VoiceNote';

/** A message that has not reached the server yet. */
export type Pending = {
  clientId: string;
  kind: 'text' | 'photo' | 'voice' | 'sticker';
  text?: string;
  stickerId?: string;
  localUri?: string;
  uploadId?: string;
  durationSec?: number;
  replyTo?: string;
  state: 'sending' | 'failed';
  createdAt: string;
};

export type ChatItem = { key: string; message?: Message; pending?: Pending };

type Props = {
  item: ChatItem;
  /** Quoted message for replies. */
  quote?: { title: string; text: string } | null;
  /** Show Sent / Delivered / Read under this (the newest own) message. */
  showStatus?: boolean;
  onLongPress?: (m: Message) => void;
  onRetry?: (p: Pending) => void;
  onLink: (url: string) => void;
  onReveal: (m: Message) => void;
  onOpenPhoto: (url: string) => void;
};

function groupReactions(list: Message['reactions']): { emoji: string; count: number; mine: boolean }[] {
  const out: { emoji: string; count: number; mine: boolean }[] = [];
  for (const r of list ?? []) {
    const g = out.find((x) => x.emoji === r.emoji);
    if (g) {
      g.count += 1;
      g.mine = g.mine || r.mine;
    } else out.push({ emoji: r.emoji, count: 1, mine: r.mine });
  }
  return out;
}

export const MessageBubble = memo(function MessageBubble({ item, quote, showStatus, onLongPress, onRetry, onLink, onReveal, onOpenPhoto }: Props) {
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  const m = item.message;
  const p = item.pending;
  const own = p ? true : !!m?.fromMe;
  const kind = p?.kind ?? m?.kind ?? 'text';
  const deleted = m?.status === 'deleted';
  const createdAt = p?.createdAt ?? m?.createdAt ?? '';

  if (m && kind === 'system')
    return (
      <View style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 6, paddingHorizontal: 16 }}>
        <Icon name="info" size={13} color={c.ink3} />
        <Text variant="caption" color="ink2" align="center">
          {m.text ?? ''} · {clockTime(m.createdAt)}
        </Text>
      </View>
    );

  let content;
  let bare = false; // stickers and gifts sit outside the bubble shape
  if (deleted)
    content = (
      <Text size={14} style={{ color: own ? c.primaryInk : c.ink2, fontStyle: 'italic' }}>
        {t('message.deleted')}
      </Text>
    );
  else if (kind === 'photo') content = <PhotoBubble url={p?.localUri ?? m?.mediaUrl ?? null} blurred={!!m?.blurred} onReveal={() => m && onReveal(m)} onOpen={onOpenPhoto} />;
  else if (kind === 'voice') content = <VoiceNote url={p?.localUri ?? m?.mediaUrl ?? null} durationSec={p?.durationSec ?? m?.durationSec ?? null} own={own} />;
  else if (kind === 'sticker') {
    bare = true;
    content = <StickerView id={p?.stickerId ?? m?.text ?? null} />;
  } else if (kind === 'gift') {
    bare = true;
    content = (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: c.accentSoft }}>
        <Icon name="gift" size={18} color={c.accentInk} />
        <Text variant="label" style={{ color: c.accentInk, flexShrink: 1 }}>
          {m?.text || t(own ? 'preview.giftSent' : 'preview.giftGot')}
        </Text>
      </View>
    );
  } else content = <RichText text={p?.text ?? m?.text ?? ''} own={own} onLink={onLink} />;

  const reactions = m && !deleted ? groupReactions(m.reactions) : [];
  const failed = p?.state === 'failed';
  const statusText = p ? (failed ? t('status.failed') : t('status.sending')) : m && own && showStatus && !deleted ? t(`status.${m.status === 'read' ? 'read' : m.status === 'delivered' ? 'delivered' : 'sent'}`) : null;
  const a11y = [own ? t('message.you') : '', deleted ? t('message.deleted') : kind === 'text' ? (p?.text ?? m?.text ?? '') : t(`kind.${kind}`), clockTime(createdAt), statusText ?? ''].filter(Boolean).join(', ');

  const bubble = (
    <View style={bare ? undefined : { maxWidth: 280, borderRadius: 16, paddingHorizontal: kind === 'photo' ? 6 : 14, paddingVertical: kind === 'photo' ? 6 : 9, backgroundColor: own ? c.primary : c.surface, borderWidth: own ? 0 : border.hairline, borderColor: c.line, opacity: p?.state === 'sending' ? 0.7 : 1 }}>
      {quote && !deleted ? <ReplyQuote title={quote.title} text={quote.text} own={own && !bare} /> : null}
      {content}
    </View>
  );

  return (
    <View style={{ paddingHorizontal: 16, marginVertical: 4, alignItems: own ? 'flex-end' : 'flex-start' }}>
      <View style={{ flexDirection: own ? 'row-reverse' : 'row', alignItems: 'flex-end', gap: 8, maxWidth: '100%' }}>
        <Pressable
          onPress={failed && p ? () => onRetry?.(p) : undefined}
          onLongPress={m && !deleted ? () => onLongPress?.(m) : undefined}
          delayLongPress={300}
          accessibilityRole="button"
          accessibilityLabel={a11y}
          accessibilityHint={failed ? t('status.retryHint') : m && !deleted ? t('message.hint') : undefined}
          style={{ flexShrink: 1 }}>
          {bubble}
        </Pressable>
        {failed ? <Icon name="warn" size={18} color={c.danger} /> : null}
        <Text variant="micro" color="ink3" style={{ marginBottom: 4 }}>
          {clockTime(createdAt)}
        </Text>
      </View>
      {reactions.length ? (
        <View style={{ flexDirection: 'row', gap: 4, marginTop: -6, marginHorizontal: 8 }}>
          {reactions.map((r) => (
            <View key={r.emoji} style={{ flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 22, paddingHorizontal: 7, borderRadius: 11, backgroundColor: r.mine ? c.primarySoft : c.surface, borderWidth: border.hairline, borderColor: r.mine ? c.primary : c.line }}>
              <Text size={12} allowFontScaling={false}>
                {r.emoji}
              </Text>
              {r.count > 1 ? (
                <Text variant="micro" weight="bold" color="ink2">
                  {r.count}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {statusText ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
          {failed ? null : m?.status === 'read' || m?.status === 'delivered' ? (
            <View style={{ flexDirection: 'row' }}>
              <Icon name="check" size={12} color={m.status === 'read' ? c.primaryText : c.ink3} strokeWidth={2.6} />
              <View style={{ marginLeft: -6 }}>
                <Icon name="check" size={12} color={m.status === 'read' ? c.primaryText : c.ink3} strokeWidth={2.6} />
              </View>
            </View>
          ) : m ? (
            <Icon name="check" size={12} color={c.ink3} strokeWidth={2.6} />
          ) : (
            <Icon name="clock" size={12} color={c.ink3} />
          )}
          <Text variant="micro" weight="semibold" color={failed ? 'dangerInk' : m?.status === 'read' ? 'primaryText' : 'ink3'}>
            {statusText}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

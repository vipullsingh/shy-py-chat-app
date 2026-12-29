// Pieces of a chat bubble shared by the club chat (K2) and private chats (M2).
import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { border, useTheme } from '@/theme';
import { Button, Dialog, Icon, IconButton, Text } from '@/ui';

import { findSticker, REACTIONS } from './stickers';

const TOKEN = /(https?:\/\/[^\s]+|www\.[^\s]+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/[^\s]*|@[\w.\u0900-\u097F]{2,30})/gi;

/** Message text with tappable links (which warn first) and highlighted @mentions. */
export function RichText({ text, own, onLink }: { text: string; own?: boolean; onLink: (url: string) => void }) {
  const { c } = useTheme();
  const base = own ? c.primaryInk : c.ink;
  const parts = text.split(TOKEN);
  return (
    <Text size={14} style={{ color: base, lineHeight: 20 }}>
      {parts.map((p, i) => {
        if (i % 2 === 0) return p;
        if (p.startsWith('@'))
          return (
            <Text key={i} size={14} weight="bold" style={{ color: own ? c.primaryInk : c.primaryText, lineHeight: 20 }}>
              {p}
            </Text>
          );
        return (
          <Text key={i} size={14} weight="semibold" accessibilityRole="link" onPress={() => onLink(p)} style={{ color: own ? c.primaryInk : c.primaryText, textDecorationLine: 'underline', lineHeight: 20 }}>
            {p}
          </Text>
        );
      })}
    </Text>
  );
}

/** Links show a warning before they open (PRD M2). Render `dialog` once and call `open(url)`. */
export function useLinkWarning(): { open: (url: string) => void; dialog: ReactNode } {
  const { t } = useTranslation('chats');
  const [url, setUrl] = useState<string | null>(null);
  const go = () => {
    const target = url && !/^https?:\/\//i.test(url) ? `https://${url}` : url;
    setUrl(null);
    if (target) void Linking.openURL(target).catch(() => {});
  };
  const dialog = (
    <Dialog visible={!!url} onClose={() => setUrl(null)} title={t('link.title')} message={t('link.message')} actions={<><Button label={t('link.open')} kind="outline" icon="globe" onPress={go} /><Button label={t('common:cancel')} kind="ghost" onPress={() => setUrl(null)} /></>}>
      <View style={{ borderRadius: 12, backgroundColor: 'transparent' }}>
        <Text variant="label" align="center" color="ink" numberOfLines={3}>
          {url ?? ''}
        </Text>
      </View>
    </Dialog>
  );
  return { open: setUrl, dialog };
}

/** A photo in a bubble. Blurred photos reveal on tap; clear ones open full screen. */
export function PhotoBubble({ url, blurred, onReveal, onOpen }: { url: string | null; blurred?: boolean; onReveal?: () => void; onOpen: (url: string) => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  if (!url)
    return (
      <View style={{ width: 196, height: 120, borderRadius: 12, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <Icon name="image" size={24} color={c.ink3} />
        <Text variant="caption" color="ink2">
          {t('photo.checking')}
        </Text>
      </View>
    );
  return (
    <Pressable onPress={() => (blurred ? onReveal?.() : onOpen(url))} accessibilityRole="button" accessibilityLabel={t(blurred ? 'photo.tapToView' : 'photo.open')} style={{ width: 196, height: 148, borderRadius: 12, overflow: 'hidden', backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
      <Image source={{ uri: url }} style={{ position: 'absolute', inset: 0 }} contentFit="cover" blurRadius={blurred ? 40 : 0} transition={150} />
      {blurred ? (
        <View style={{ alignItems: 'center', gap: 8 }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.scrim, opacity: 0.75, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="eye" size={22} color="#FFFFFF" />
          </View>
          <View style={{ paddingHorizontal: 10, minHeight: 24, borderRadius: 12, backgroundColor: c.surface, justifyContent: 'center' }}>
            <Text variant="label" weight="bold">
              {t('photo.tapToView')}
            </Text>
          </View>
        </View>
      ) : null}
    </Pressable>
  );
}

export function PhotoViewer({ url, onClose }: { url: string | null; onClose: () => void }) {
  const { c } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!url} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: c.scrim }}>
        {url ? <Image source={{ uri: url }} style={{ flex: 1 }} contentFit="contain" accessibilityLabel={t('chats:photo.photo')} /> : null}
        <IconButton icon="close" label={t('close')} onPress={onClose} color="#FFFFFF" bg="rgba(0,0,0,0.45)" style={{ position: 'absolute', top: insets.top + 8, right: 12 }} />
      </View>
    </Modal>
  );
}

export function StickerView({ id, size = 84 }: { id: string | null; size?: number }) {
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  const s = findSticker(id);
  const bg = s.tone === 'good' ? c.goodSoft : s.tone === 'accent' ? c.accentSoft : c.primarySoft;
  const fg = s.tone === 'good' ? c.goodInk : s.tone === 'accent' ? c.accentInk : c.primaryText;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t('sticker.a11y', { name: t(`sticker.${s.id}`) })} style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-3deg' }] }}>
      <Icon name={s.icon} size={size * 0.52} color={fg} />
    </View>
  );
}

export function DayChip({ label }: { label: string }) {
  const { c } = useTheme();
  return (
    <View style={{ alignSelf: 'center', minHeight: 22, paddingHorizontal: 12, borderRadius: 11, backgroundColor: c.surface2, justifyContent: 'center', marginVertical: 10 }}>
      <Text variant="micro" weight="semibold" color="ink2" accessibilityRole="header">
        {label}
      </Text>
    </View>
  );
}

/** The row of reactions at the top of a message menu. `mine` is the one already chosen. */
export function ReactionPicker({ mine, onPick }: { mine?: string | null; onPick: (emoji: string | null) => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {REACTIONS.map((e) => {
        const on = mine === e;
        return (
          <Pressable
            key={e}
            onPress={() => onPick(on ? null : e)}
            accessibilityRole="button"
            accessibilityLabel={t(on ? 'message.removeReaction' : 'message.reactWith', { emoji: e })}
            accessibilityState={{ selected: on }}
            style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.primarySoft : c.surface2, borderWidth: on ? border.thin : 0, borderColor: c.primary }}>
            <Text size={22} allowFontScaling={false}>
              {e}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The quoted message above a reply. */
export function ReplyQuote({ title, text, own }: { title: string; text: string; own?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ borderLeftWidth: border.badge, borderLeftColor: own ? c.primaryInk : c.primary, paddingLeft: 8, marginBottom: 6, opacity: 0.85 }}>
      <Text variant="micro" weight="bold" style={{ color: own ? c.primaryInk : c.primaryText }} numberOfLines={1}>
        {title}
      </Text>
      <Text variant="caption" style={{ color: own ? c.primaryInk : c.ink2 }} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

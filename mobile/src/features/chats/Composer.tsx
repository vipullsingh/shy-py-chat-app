// The message input bar shared by the club chat (K2) and private chats (M2):
// text, stickers, voice messages, an optional gift button and one extra action on the left.
import { useImperativeHandle, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { border, fontFamily, useTheme } from '@/theme';
import { Icon, IconButton, Sheet, Text, type IconName } from '@/ui';

import { STICKERS } from './stickers';
import { VoiceRecorder } from './VoiceRecorder';

export type ComposerHandle = { insert: (text: string) => void; focus: () => void };

export type ComposerProps = {
  placeholder: string;
  maxLength: number;
  /** Longest voice message in seconds. */
  maxVoiceSec: number;
  /** Offline or not allowed right now: everything is disabled. */
  disabled?: boolean;
  /** Seconds until the next message may be sent (slow mode). */
  cooldownSec?: number;
  /** A line above the input, e.g. the slow-mode note. */
  note?: ReactNode;
  left?: { icon: IconName; label: string; onPress: () => void };
  onGift?: () => void;
  /** false for message requests: text only. */
  media?: boolean;
  onSendText: (text: string) => void;
  onSendSticker: (id: string) => void;
  onSendVoice: (uri: string, durationSec: number) => void;
  onTyping?: () => void;
  reply?: { title: string; text: string } | null;
  onCancelReply?: () => void;
  ref?: Ref<ComposerHandle>;
};

export function Composer({ placeholder, maxLength, maxVoiceSec, disabled, cooldownSec = 0, note, left, onGift, media = true, onSendText, onSendSticker, onSendVoice, onTyping, reply, onCancelReply, ref }: ComposerProps) {
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [recording, setRecording] = useState(false);
  const [stickers, setStickers] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  useImperativeHandle(ref, () => ({
    insert: (s: string) => {
      setText((cur) => (cur && !cur.endsWith(' ') ? `${cur} ${s}` : `${cur}${s}`).slice(0, maxLength));
      input.current?.focus();
    },
    focus: () => input.current?.focus(),
  }));

  const waiting = cooldownSec > 0;
  const hasText = text.trim().length > 0;
  const send = () => {
    const value = text.trim();
    if (!value || waiting || disabled) return;
    onSendText(value);
    setText('');
  };

  return (
    <View style={{ backgroundColor: c.surface, borderTopWidth: border.hairline, borderTopColor: c.line, paddingBottom: insets.bottom + 6, paddingTop: 6 }}>
      {note}
      {reply ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginBottom: 6, paddingLeft: 12, borderLeftWidth: border.badge, borderLeftColor: c.primary }}>
          <View style={{ flex: 1 }}>
            <Text variant="caption" weight="bold" color="primaryText" numberOfLines={1}>
              {reply.title}
            </Text>
            <Text variant="caption" color="ink2" numberOfLines={1}>
              {reply.text}
            </Text>
          </View>
          <IconButton icon="close" label={t('composer.cancelReply')} onPress={onCancelReply} size={18} color={c.ink2} />
        </View>
      ) : null}
      {recording ? (
        <VoiceRecorder
          maxSec={maxVoiceSec}
          onCancel={() => setRecording(false)}
          onDone={(uri, sec) => {
            setRecording(false);
            onSendVoice(uri, sec);
          }}
        />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, paddingHorizontal: 6 }}>
          {left ? <IconButton icon={left.icon} label={left.label} onPress={left.onPress} disabled={disabled} color={c.ink2} /> : <View style={{ width: 8 }} />}
          <View style={{ flex: 1, minHeight: 44, maxHeight: 120, borderRadius: 22, backgroundColor: c.surface2, flexDirection: 'row', alignItems: 'flex-end', paddingLeft: 16, paddingRight: 4 }}>
            <TextInput
              ref={input}
              value={text}
              onChangeText={(v) => {
                setText(v);
                if (v) onTyping?.();
              }}
              editable={!disabled}
              multiline
              maxLength={maxLength}
              placeholder={placeholder}
              placeholderTextColor={c.ink3}
              selectionColor={c.primary}
              accessibilityLabel={placeholder}
              maxFontSizeMultiplier={2}
              style={{ flex: 1, color: c.ink, fontFamily: fontFamily.regular, fontSize: 15, paddingVertical: 11, minHeight: 44, textAlignVertical: 'center' }}
            />
            {media ? (
              <Pressable onPress={disabled ? undefined : () => setStickers(true)} accessibilityRole="button" accessibilityLabel={t('composer.stickers')} accessibilityState={{ disabled: !!disabled }} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}>
                <Icon name="smile" size={20} color={c.ink2} />
              </Pressable>
            ) : null}
          </View>
          {onGift ? <IconButton icon="gift" label={t('composer.gift')} onPress={onGift} disabled={disabled} color={c.ink2} /> : null}
          {waiting ? (
            <View accessible accessibilityLabel={t('composer.waitA11y', { count: cooldownSec })} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center', marginLeft: 2 }}>
              <Text variant="label" weight="bold" color="ink2" allowFontScaling={false}>
                {cooldownSec}
              </Text>
            </View>
          ) : hasText || !media ? (
            <IconButton icon="send" label={t('common:send')} onPress={send} disabled={disabled || !hasText} bg={c.primary} color={c.primaryInk} size={20} style={{ marginLeft: 2 }} />
          ) : (
            <IconButton icon="mic" label={t('composer.record')} onPress={() => setRecording(true)} disabled={disabled} bg={c.primary} color={c.primaryInk} size={20} style={{ marginLeft: 2 }} />
          )}
        </View>
      )}

      <Sheet visible={stickers} onClose={() => setStickers(false)} title={t('composer.stickers')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center', paddingBottom: 8 }}>
          {STICKERS.map((s) => (
            <Pressable
              key={s.id}
              accessibilityRole="button"
              accessibilityLabel={t(`sticker.${s.id}`)}
              onPress={() => {
                setStickers(false);
                if (!waiting) onSendSticker(s.id);
              }}
              style={({ pressed }) => ({ width: 72, height: 72, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: s.tone === 'good' ? c.goodSoft : s.tone === 'accent' ? c.accentSoft : c.primarySoft, transform: [{ rotate: pressed ? '-4deg' : '0deg' }] })}>
              <Icon name={s.icon} size={36} color={s.tone === 'good' ? c.goodInk : s.tone === 'accent' ? c.accentInk : c.primaryText} />
            </Pressable>
          ))}
        </View>
      </Sheet>
    </View>
  );
}

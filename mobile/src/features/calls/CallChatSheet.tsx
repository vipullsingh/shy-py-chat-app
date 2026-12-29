// In-call text panel (C4 "Chat"). Messages live only in memory: they go when the call ends.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useOnline } from '@/lib/online';
import { useLimit } from '@/state/auth';
import { useUI } from '@/state/ui';
import { useTheme } from '@/theme';
import { Field, Icon, IconButton, Sheet, Text } from '@/ui';

import { sendChat, setChatOpen } from './callManager';
import { useCallUI } from './store';

export function CallChatSheet({ peerName }: { peerName: string }) {
  const { t } = useTranslation('calls');
  const { c } = useTheme();
  const online = useOnline();
  const max = useLimit('messageMax', 2000);
  const open = useCallUI((s) => s.chatOpen);
  const lines = useCallUI((s) => s.chat);
  const [text, setText] = useState('');

  const send = () => {
    const body = text.trim();
    if (!body) return;
    setText('');
    void sendChat(body);
  };

  // The report sheet must not open on top of this one.
  const reportNote = (id: string) => {
    setChatOpen(false);
    useUI.getState().openReport({ type: 'gift_note', id, nickname: peerName });
  };

  return (
    <Sheet
      visible={open}
      onClose={() => setChatOpen(false)}
      title={t('chat.title')}
      maxHeight={0.75}
      contentStyle={{ gap: 8, minHeight: 180 }}
      footer={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Field value={text} onChangeText={setText} placeholder={t('chat.placeholder', { name: peerName })} maxLength={max} returnKeyType="send" onSubmitEditing={send} submitBehavior="submit" height={48} style={{ flex: 1 }} />
          <IconButton icon="send" label={t('common:send')} onPress={send} disabled={!online || !text.trim()} color={c.primaryInk} bg={c.primary} />
        </View>
      }>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'center' }}>
        <Icon name="clock" size={14} color="ink3" />
        <Text variant="caption" color="ink2">
          {t('chat.disappears')}
        </Text>
      </View>
      {lines.length === 0 ? (
        <Text color="ink2" align="center" style={{ marginVertical: 24 }}>
          {t('chat.empty', { name: peerName })}
        </Text>
      ) : (
        lines.map((l) =>
          l.kind === 'gift' ? (
            <Pressable
              key={l.id}
              disabled={!l.giftNoteId}
              onLongPress={() => l.giftNoteId && reportNote(l.giftNoteId)}
              accessibilityRole={l.giftNoteId ? 'button' : 'text'}
              accessibilityLabel={l.text}
              accessibilityHint={l.giftNoteId ? t('chat.reportNoteHint') : undefined}
              accessibilityActions={l.giftNoteId ? [{ name: 'activate', label: t('chat.reportNote') }] : undefined}
              onAccessibilityAction={() => l.giftNoteId && reportNote(l.giftNoteId)}
              style={{ alignSelf: 'center', minHeight: l.giftNoteId ? 44 : undefined, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: c.accentSoft }}>
              <Icon name="gift" size={16} color="accentInk" />
              <Text variant="label" color="accentInk" style={{ flexShrink: 1 }}>
                {l.text}
              </Text>
            </Pressable>
          ) : (
            <View key={l.id} style={{ alignSelf: l.fromMe ? 'flex-end' : 'flex-start', maxWidth: '82%', gap: 2 }}>
              <View accessible accessibilityLabel={`${l.fromMe ? t('chat.you') : peerName}: ${l.text}`} style={{ borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: l.fromMe ? c.primarySoft : c.surface2, opacity: l.failed ? 0.6 : 1 }}>
                <Text>{l.text}</Text>
              </View>
              {l.failed ? (
                <Text variant="micro" color="dangerInk" align="right">
                  ⚠ {t('chat.failed')}
                </Text>
              ) : null}
            </View>
          ),
        )
      )}
    </Sheet>
  );
}

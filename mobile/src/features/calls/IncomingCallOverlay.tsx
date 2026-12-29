// Full-screen incoming call (socket `call.ringing`): Faves who may ring, and Wake me up calls.
// TODO(native): hand this to CallKit (iOS) and the telecom ConnectionService (Android) so it also rings
// on the lock screen and when the app is closed. Until then it rings only while the app is open.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useOnline } from '@/lib/online';
import { useTheme } from '@/theme';
import { Avatar, RatingText, Text } from '@/ui';

import { acceptRing, declineRing } from './callManager';
import { GlassCard, GlassControl } from './parts';
import { useCallUI } from './store';
import { avatarUri } from './util';

export function IncomingCallOverlay() {
  const { t } = useTranslation('calls');
  const { c, night } = useTheme();
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const ring = useCallUI((s) => s.ringing);
  const [joining, setJoining] = useState(false);
  const name = ring?.peer?.nickname ?? t('common:unavailableUser');

  const accept = async () => {
    setJoining(true);
    await acceptRing();
    setJoining(false);
  };

  return (
    <Modal visible={!!ring} animationType="fade" onRequestClose={declineRing} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: night.bottom }}>
        <LinearGradient colors={[night.top, night.bottom]} style={{ position: 'absolute', inset: 0 }} />
        {ring ? (
          <View style={{ flex: 1, paddingTop: insets.top + 48, paddingBottom: insets.bottom + 32, paddingHorizontal: 16, alignItems: 'center' }}>
            <Text variant="label" style={{ color: night.ink2, letterSpacing: 0.6, textTransform: 'uppercase' }}>
              {ring.type === 'video' ? t('ring.video') : t('ring.voice')}
            </Text>
            <View style={{ marginTop: 40 }}>
              <Avatar name={name} uri={avatarUri(ring.peer)} size={128} ring={c.good} />
            </View>
            <Text variant="display" align="center" style={{ color: night.ink, marginTop: 24 }} accessibilityRole="header">
              {name}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
              <RatingText value={ring.peer?.rating} size={13} color={night.ink2} />
              <Text variant="label" weight="regular" style={{ color: night.ink2 }}>
                · {ring.peerIsFave ? t('ring.fave') : t('ring.calling')}
              </Text>
            </View>
            {ring.topic ? (
              <GlassCard style={{ alignSelf: 'stretch', marginTop: 28, gap: 6 }}>
                <Text variant="caption" weight="bold" style={{ color: night.ink2, letterSpacing: 0.6, textTransform: 'uppercase' }}>
                  {t('call.topic')}
                </Text>
                <Text size={14} numberOfLines={3} style={{ color: night.ink }}>
                  {ring.topic.text}
                </Text>
              </GlassCard>
            ) : null}
            <View style={{ flex: 1 }} />
            <View style={{ flexDirection: 'row', alignSelf: 'stretch', justifyContent: 'space-around' }}>
              <GlassControl icon="phoneend" label={t('common:decline')} onPress={declineRing} danger size={68} />
              <GlassControl icon="phone" label={joining ? t('connecting.joining') : t('common:accept')} onPress={accept} good disabled={joining || !online} size={68} />
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

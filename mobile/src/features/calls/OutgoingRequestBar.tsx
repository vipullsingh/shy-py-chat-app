// C1 waiting bar: one small bar per request this user sent, with a countdown and Cancel.
// Reads useRequests().outgoing. Mounted once in src/app/_layout.tsx.
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { callsApi } from '@/api/calls';
import { useLimit } from '@/state/auth';
import { useCall } from '@/state/call';
import { useRequests } from '@/state/requests';
import { toast } from '@/state/ui';
import { border, useTheme } from '@/theme';
import { Avatar, Button, Text } from '@/ui';

import { TimeRing } from './parts';
import { useHeldRoom } from '@/features/clubs/heldRoom';

import { BAR_STEP, secondsLeft, useNow, useOverlayPlace } from './util';

export function OutgoingRequestBar() {
  const { t } = useTranslation('calls');
  const { c } = useTheme();
  const place = useOverlayPlace();
  const outgoing = useRequests((s) => s.outgoing);
  const inCall = useCall((s) => !!s.current);
  const inRoom = useHeldRoom((s) => !!s.held); // the mini room bar sits in the same place as the mini call bar
  const ttl = useLimit('requestTtlSec', 120);
  const waiting = outgoing.filter((r) => r.status === 'waiting');
  const now = useNow(1000, waiting.length > 0);

  // A request that runs out while the socket is quiet still leaves the bar.
  useEffect(() => {
    for (const r of useRequests.getState().outgoing) {
      if (r.status === 'waiting' && Date.parse(r.expiresAt) + 1500 < now) {
        useRequests.getState().removeOutgoing(r.id);
        toast(t('outgoing.expired', { name: r.person.nickname }));
      }
    }
  }, [now, t]);

  if (!place.visible || waiting.length === 0) return null;

  const cancel = (id: string) => {
    useRequests.getState().removeOutgoing(id);
    void callsApi.cancelRequest(id).catch(() => {});
  };

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, bottom: place.bottom + (inCall || inRoom ? BAR_STEP : 0), gap: 8, zIndex: 20 }}>
      {waiting.map((r) => {
        const left = secondsLeft(r.expiresAt, now);
        return (
          <View key={r.id} accessibilityRole="summary" style={{ minHeight: BAR_STEP - 8, borderRadius: 20, backgroundColor: c.surface, borderWidth: border.thin, borderColor: c.primary, paddingLeft: 10, paddingRight: 10, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar name={r.person.nickname} uri={r.person.avatarUrl} size={36} />
            <View style={{ flex: 1 }}>
              <Text variant="label" size={14} weight="bold" numberOfLines={1}>
                {t('outgoing.waiting', { name: r.person.nickname })}
              </Text>
              <Text variant="caption" color="ink2" numberOfLines={1}>
                {t('outgoing.keepBrowsing')}
              </Text>
            </View>
            <TimeRing secondsLeft={left} total={ttl} size={40} label={t('outgoing.timeLeft', { count: Math.ceil(left) })} />
            <Button label={t('common:cancel')} kind="outline" height={36} onPress={() => cancel(r.id)} accessibilityLabel={t('outgoing.cancelA11y', { name: r.person.nickname })} />
          </View>
        );
      })}
    </View>
  );
}

// P8 Notifications. Spec: docs/screens/P8.md. Design: design/screens/light/P8-*.svg
import * as Notifications from 'expo-notifications';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Linking, Platform, View } from 'react-native';

import { settingsApi, type NotificationSettings } from '@/api/settings';
import { useSettings } from '@/features/profile/settings';
import { OptionSheet, QueryGate, qk } from '@/features/profile/shared';
import { currentLanguage } from '@/i18n';
import { useOnline } from '@/lib/online';
import { Card, Icon, ListGroup, ListRow, Screen, SkeletonList, Text, TopBar } from '@/ui';

type SwitchKey = Exclude<keyof NotificationSettings, 'quietHours'>;
const SWITCHES: SwitchKey[] = ['talkRequests', 'messages', 'messageRequests', 'comments', 'favesTopic', 'favesAvailable', 'clubRooms', 'clubMentions', 'gifts', 'offers'];

// Every half hour of the day as "HH:MM".
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

function timeLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const d = new Date(2000, 0, 1, h, m);
  try {
    return d.toLocaleTimeString(currentLanguage() === 'hi' ? 'hi-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
  } catch {
    return hhmm;
  }
}

const deviceTz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
};

/** null while unknown (and on web, where the browser owns the permission). */
function useSystemNotificationsOff(): boolean {
  const [off, setOff] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let alive = true;
    const check = () =>
      Notifications.getPermissionsAsync().then(
        (p) => alive && setOff(!p.granted),
        () => {},
      );
    void check();
    // Re-check when the user comes back from system settings.
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void check();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return off;
}

export default function P8Notifications() {
  const { t } = useTranslation('profile');
  const online = useOnline();
  const systemOff = useSystemNotificationsOff();
  const n = useSettings<NotificationSettings>(qk.notifications, settingsApi.notifications, settingsApi.patchNotifications);
  const [sheet, setSheet] = useState<'start' | 'end' | null>(null);
  const timeOptions = TIMES.map((v) => ({ value: v, label: timeLabel(v) }));

  return (
    <Screen header={<TopBar title={t('notif.title')} back />} scroll contentStyle={{ paddingHorizontal: 16, paddingTop: 8, gap: 20 }}>
      {systemOff ? (
        <Card tone="accent" onPress={() => void Linking.openSettings().catch(() => {})} accessibilityLabel={`${t('notif.systemOff')}. ${t('notif.systemOffAction')}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Icon name="bell" size={24} color="accentInk" />
          <View style={{ flex: 1, gap: 2 }}>
            <Text weight="bold">{t('notif.systemOff')}</Text>
            <Text variant="caption" color="ink2">
              {t('notif.systemOffAction')}
            </Text>
          </View>
          <Icon name="chev" size={18} color="ink2" />
        </Card>
      ) : null}

      <QueryGate query={n.query} skeleton={<SkeletonList count={8} height={54} style={{ padding: 0 }} />}>
        {(s) => {
          const quiet = s.quietHours ?? { enabled: false, start: '23:00', end: '07:00', tz: deviceTz() };
          const setQuiet = (patch: Partial<NotificationSettings['quietHours']>) => n.update({ quietHours: { ...quiet, ...patch, tz: deviceTz() } });
          return (
            <>
              <ListGroup>
                {SWITCHES.map((key) => (
                  <ListRow key={key} title={t(`notif.switch.${key}`)} sub={key === 'offers' ? t('notif.offersSub') : undefined} toggle={!!s[key]} disabled={!online} onToggle={(value) => n.update({ [key]: value } as Partial<NotificationSettings>)} />
                ))}
              </ListGroup>

              <ListGroup label={t('notif.quiet')}>
                <ListRow title={t('notif.quiet')} sub={t('notif.quietSub')} toggle={quiet.enabled} disabled={!online} onToggle={(enabled) => setQuiet({ enabled })} />
                <ListRow title={t('notif.from')} value={timeLabel(quiet.start)} disabled={!online || !quiet.enabled} onPress={() => setSheet('start')} />
                <ListRow title={t('notif.to')} value={timeLabel(quiet.end)} disabled={!online || !quiet.enabled} onPress={() => setSheet('end')} />
              </ListGroup>

              <View style={{ gap: 6, marginHorizontal: 6 }}>
                <Text variant="caption" color="ink3">
                  {t('notif.tz', { tz: quiet.tz || deviceTz() })}
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                  <Icon name="shield" size={16} color="ink2" />
                  <Text variant="caption" color="ink2" style={{ flex: 1 }}>
                    {t('notif.safety')}
                  </Text>
                </View>
              </View>

              <OptionSheet visible={sheet === 'start'} title={t('notif.from')} options={timeOptions} value={quiet.start} onClose={() => setSheet(null)} onPick={(start) => setQuiet({ start })} />
              <OptionSheet visible={sheet === 'end'} title={t('notif.to')} options={timeOptions} value={quiet.end} onClose={() => setSheet(null)} onPick={(end) => setQuiet({ end })} />
            </>
          );
        }}
      </QueryGate>
    </Screen>
  );
}

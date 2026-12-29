// O8 Permissions. Spec: docs/screens/O8.md. Design: design/screens/light/O8-*.svg
// Explains notifications and the microphone before each system prompt. Camera, photos and location
// are never asked here: those are requested at first use.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { ApiError } from '@/api/client';
import { onboardingApi } from '@/api/onboarding';
import { advance, recoverStep, STEP_NUMBER } from '@/features/onboarding/flow';
import { requestMicrophone, requestNotifications } from '@/features/onboarding/permissions';
import { registerDevice } from '@/lib/device';
import { OnboardingShell } from '@/features/onboarding/Shell';
import { useOnline } from '@/lib/online';
import { useTheme } from '@/theme';
import { Button, Card, Icon, Tag, Text, type IconName } from '@/ui';

type Choice = 'allowed' | 'denied' | 'later' | null;

function PermissionCard({ icon, title, body, choice, asking, onAllow, onLater }: { icon: IconName; title: string; body: string; choice: Choice; asking: boolean; onAllow: () => void; onLater: () => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('onboarding');
  return (
    <Card>
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
        <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: choice === 'allowed' ? c.goodSoft : c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={24} color={choice === 'allowed' ? c.goodInk : c.primaryText} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="heading">{title}</Text>
          <Text variant="label" weight="regular" color="ink2">
            {body}
          </Text>
        </View>
      </View>
      <View style={{ marginTop: 14 }} accessibilityLiveRegion="polite">
        {choice === 'allowed' ? (
          <Tag label={t('permissions.allowed')} tone="good" icon="check" />
        ) : choice === 'denied' ? (
          <Text variant="label" weight="regular" color="ink2">
            {t('permissions.denied')}
          </Text>
        ) : choice === 'later' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <Text variant="label" weight="regular" color="ink2" style={{ flex: 1 }}>
              {t('permissions.later')}
            </Text>
            <Button kind="soft" height={36} label={t('common:allow')} accessibilityLabel={t('permissions.allowA11y', { name: title })} loading={asking} onPress={onAllow} />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end' }}>
            <Button kind="outline" height={44} full={false} label={t('common:notNow')} accessibilityLabel={t('permissions.notNowA11y', { name: title })} onPress={onLater} disabled={asking} />
            <Button kind="soft" height={44} full={false} label={t('common:allow')} accessibilityLabel={t('permissions.allowA11y', { name: title })} loading={asking} onPress={onAllow} />
          </View>
        )}
      </View>
    </Card>
  );
}

export default function O8Permissions() {
  const { c } = useTheme();
  const { t } = useTranslation('onboarding');
  const online = useOnline();
  const [notifications, setNotifications] = useState<Choice>(null);
  const [microphone, setMicrophone] = useState<Choice>(null);
  const [asking, setAsking] = useState<'notifications' | 'microphone' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (which: 'notifications' | 'microphone') => {
    if (asking) return;
    setAsking(which);
    const granted = which === 'notifications' ? await requestNotifications() : await requestMicrophone();
    (which === 'notifications' ? setNotifications : setMicrophone)(granted ? 'allowed' : 'denied');
    if (which === 'notifications' && granted) void registerDevice(); // now there is a push token to send
    setAsking(null);
  };

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await onboardingApi.permissions({ notifications: notifications === 'allowed', microphone: microphone === 'allowed' });
      await advance(res.onboardingStep);
    } catch (e) {
      if (recoverStep(e)) return;
      setError(e instanceof ApiError && e.isNetwork ? t('common:error.network') : t('common:error.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <OnboardingShell
      step={STEP_NUMBER.permissions}
      title={t('permissions.title')}
      sub={t('permissions.sub')}
      footer={
        <View style={{ gap: 8 }}>
          {error ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="polite">
              <Icon name="warn" size={18} color={c.dangerInk} />
              <Text variant="label" color="dangerInk" style={{ flex: 1 }}>
                {error}
              </Text>
            </View>
          ) : null}
          <Button label={t('permissions.start')} loading={busy} disabled={!online || !!asking} onPress={() => void start()} />
        </View>
      }>
      <PermissionCard icon="bell" title={t('permissions.notifications.title')} body={t('permissions.notifications.body')} choice={notifications} asking={asking === 'notifications'} onAllow={() => void ask('notifications')} onLater={() => setNotifications('later')} />
      <PermissionCard icon="mic" title={t('permissions.microphone.title')} body={t('permissions.microphone.body')} choice={microphone} asking={asking === 'microphone'} onAllow={() => void ask('microphone')} onLater={() => setMicrophone('later')} />
      <Text variant="caption" color="ink2" align="center">
        {t('permissions.changeLater')}
      </Text>
    </OnboardingShell>
  );
}

// O1 Splash. Spec: docs/screens/O1.md. Design: design/screens/light/O1-splash.svg
// Shows the brand while the session loads. The auth gate (src/lib/gate.ts) redirects as soon as
// the session is known. After 2 seconds without an answer, or on a network failure, the offline
// state shows with a retry. An unsupported app version blocks with "Update ShyPy".
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { UpdateGate, useMustUpdate } from '@/features/onboarding/UpdateGate';
import { useOnline } from '@/lib/online';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme';
import { Button, Logo, Screen, Text } from '@/ui';

export default function O1Splash() {
  const { t } = useTranslation();
  const { brandGradient } = useTheme();
  const status = useAuth((s) => s.status);
  const online = useOnline();
  const mustUpdate = useMustUpdate();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (status !== 'loading') return;
    const timer = setTimeout(() => setSlow(true), 2000);
    return () => clearTimeout(timer);
  }, [status]);

  // The update dialog wins over the offline state: retrying cannot help an unsupported version.
  const offline = !mustUpdate && (status === 'offline' || (slow && status === 'loading'));

  return (
    <Screen bg="brand">
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        <View style={{ width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' }}>
          <Logo size={120} fill="#FFFFFF" eye={brandGradient[1]} />
        </View>
        <Text variant="display" size={44} style={{ color: '#FFFFFF', lineHeight: 54 }} accessibilityRole="header">
          ShyPy
        </Text>
        <Text style={{ color: '#FFFFFF', opacity: 0.85 }} align="center">
          {t('onboarding:splash.tagline')}
        </Text>
      </View>
      {offline ? (
        <View style={{ padding: 24, gap: 12, alignItems: 'center' }}>
          <Text style={{ color: '#FFFFFF' }} weight="semibold" align="center" accessibilityRole="alert">
            {online ? t('onboarding:splash.slow') : t('common:offline')}
          </Text>
          <Button kind="glass" label={t('common:retry')} loading={status === 'loading' && !slow} onPress={() => { setSlow(false); void useAuth.getState().hydrate(); }} />
        </View>
      ) : (
        <View style={{ height: 96 }} />
      )}
      <UpdateGate />
    </Screen>
  );
}

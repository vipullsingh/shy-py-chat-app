// The closed "ShyPy is for adults" screen (O4). Shown after an under-18 birth date, and again whenever
// that account tries to sign in: the server answers 403 `underage` and there is no way back.
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, View } from 'react-native';

import { ApiError } from '@/api/client';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme';
import { Button, Icon, Screen, Text } from '@/ui';

/** True when the server refused because the account belongs to someone under 18. */
export const isUnderage = (e: unknown): boolean => e instanceof ApiError && e.code === 'underage';

/** `signedIn` adds the sign-out button; on the sign-in screens there is no session to end. */
export function AdultsOnly({ signedIn = false }: { signedIn?: boolean }) {
  const { c } = useTheme();
  const { t } = useTranslation('onboarding');
  // No way back to change the date: swallow the Android back button.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);
  return (
    <Screen padded footer={signedIn ? <Button kind="outline" label={t('age.closed.signOut')} onPress={() => void useAuth.getState().signOut({ remote: true })} /> : undefined}>
      <View style={{ flex: 1, justifyContent: 'center', gap: 12 }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center', marginBottom: 6 }}>
          <Icon name="lock" size={34} color={c.ink2} />
        </View>
        <Text variant="display" accessibilityRole="header">
          {t('age.closed.title')}
        </Text>
        <Text color="ink2">{t('age.closed.body')}</Text>
        <Text color="ink2">{t('age.closed.support')}</Text>
      </View>
    </Screen>
  );
}

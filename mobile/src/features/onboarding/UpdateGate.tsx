// Blocking "Update ShyPy" dialog (O1). Shown when the installed version is below the server's minimum.
// Mounted on the splash, the welcome screen and the feed, so every way into the app is covered.
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';

import { useAuth } from '@/state/auth';
import { Button, Dialog, Logo } from '@/ui';

import { STORE_URL } from './links';
import { useMeta } from './useMeta';

/** true when version a is lower than version b ("1.2.0" < "1.10.0"). */
export function isOlder(a: string, b: string): boolean {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d < 0;
  }
  return false;
}

export function useMustUpdate(): boolean {
  const meta = useMeta();
  const fromBootstrap = useAuth((s) => s.bootstrap?.minVersion);
  const fromMeta = Platform.OS === 'ios' ? meta.data?.minVersion?.ios : Platform.OS === 'android' ? meta.data?.minVersion?.android : undefined;
  const min = fromMeta ?? (typeof fromBootstrap === 'string' ? fromBootstrap : null);
  const installed = Constants.expoConfig?.version ?? '1.0.0';
  return !!min && isOlder(installed, min);
}

export function UpdateGate() {
  const { t } = useTranslation();
  const mustUpdate = useMustUpdate();
  const url = Platform.OS === 'ios' ? STORE_URL.ios : STORE_URL.android;
  return (
    <Dialog
      visible={mustUpdate}
      top={<Logo size={56} />}
      title={t('common:update.title')}
      message={t('common:update.message')}
      actions={<Button label={t('common:update.button')} onPress={() => void Linking.openURL(url)} />}
    />
  );
}

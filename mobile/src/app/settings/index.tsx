// P6 Settings. Spec: docs/screens/P6.md. Design: design/screens/light/P6-*.svg
import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { settingsApi, type AppSettings } from '@/api/settings';
import { useSettings } from '@/features/profile/settings';
import { OptionSheet, go, openPlus, qk, useMoneyEnabled } from '@/features/profile/shared';
import { LANGUAGES, currentLanguage, setLanguage, type AppLanguage } from '@/i18n';
import { useOnline } from '@/lib/online';
import { useAuth } from '@/state/auth';
import { useCall } from '@/state/call';
import { useTheme, type ThemeMode } from '@/theme';
import { Button, Dialog, ListGroup, ListRow, Screen, Text, TopBar } from '@/ui';

const THEMES: ThemeMode[] = ['system', 'light', 'dark'];

export default function P6Settings() {
  const { t } = useTranslation('profile');
  const online = useOnline();
  const money = useMoneyEnabled();
  const inCall = useCall((s) => !!s.current);
  const banned = useAuth((s) => s.bootstrap?.restriction?.level === 'ban');
  const { mode, setMode } = useTheme();
  const app = useSettings<AppSettings>(qk.app, settingsApi.app, settingsApi.patchApp);
  const blocks = useQuery({ queryKey: qk.blocks, queryFn: () => settingsApi.blocks() });
  const [sheet, setSheet] = useState<'language' | 'theme' | null>(null);
  const [dialog, setDialog] = useState<'archived' | 'logout' | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const language = currentLanguage();
  const callsReady = !!app.data && online;
  const blockedCount = blocks.data ? `${blocks.data.items.length}${blocks.data.nextCursor ? '+' : ''}` : undefined;

  const logout = async () => {
    setLoggingOut(true);
    await useAuth.getState().signOut({ remote: true });
  };

  return (
    <Screen header={<TopBar title={t('settings.title')} back />} scroll contentStyle={{ paddingHorizontal: 20, paddingTop: 8, gap: 20 }}>
      <ListGroup>
        <ListRow icon="user" title={t('settings.account')} onPress={() => go('/settings/account')} />
        <ListRow icon="lock" title={t('settings.privacy')} onPress={() => go('/settings/privacy')} />
        <ListRow icon="bell" title={t('settings.notifications')} onPress={() => go('/settings/notifications')} />
      </ListGroup>

      <ListGroup label={t('settings.calls')}>
        <ListRow icon="mic" title={t('settings.noise')} sub={t('settings.noiseSub')} toggle={app.data?.noiseSuppression ?? true} disabled={!callsReady} onToggle={(noiseSuppression) => app.update({ noiseSuppression })} />
        <ListRow icon="bolt" title={t('settings.lessData')} sub={t('settings.lessDataSub')} toggle={app.data?.useLessData ?? false} disabled={!callsReady} onToggle={(useLessData) => app.update({ useLessData })} />
      </ListGroup>

      <ListGroup label={t('settings.app')}>
        <ListRow icon="globe" title={t('settings.language')} value={LANGUAGES.find((l) => l.code === language)?.label} onPress={() => setSheet('language')} />
        <ListRow icon="moon" title={t('settings.theme')} value={t(`settings.themes.${mode}`)} onPress={() => setSheet('theme')} />
      </ListGroup>

      <ListGroup>
        <ListRow icon="block" title={t('settings.blocked')} value={blockedCount} onPress={() => go('/settings/blocked')} />
        <ListRow icon="chat" title={t('settings.archived')} onPress={() => setDialog('archived')} />
        {money ? <ListRow icon="crown" title={t('settings.plus')} disabled={inCall} onPress={() => openPlus()} /> : null}
        {money && !banned ? <ListRow icon="gift" title={t('settings.coins')} onPress={() => go('/coins')} /> : null}
      </ListGroup>

      <ListGroup label={t('settings.help')}>
        <ListRow icon="help" title={t('settings.helpCentre')} onPress={() => go('/settings/legal?doc=help')} />
        <ListRow icon="mail" title={t('settings.contact')} onPress={() => go('/settings/contact')} />
        <ListRow icon="shield" title={t('settings.grievance')} onPress={() => go('/settings/grievance')} />
        <ListRow icon="doc" title={t('settings.tickets')} onPress={() => go('/settings/tickets')} />
        <ListRow icon="check" title={t('settings.consents')} onPress={() => go('/settings/consents')} />
      </ListGroup>

      <ListGroup label={t('settings.about')}>
        <ListRow icon="book" title={t('settings.rules')} onPress={() => go('/settings/legal?doc=rules')} />
        <ListRow icon="doc" title={t('settings.terms')} onPress={() => go('/settings/legal?doc=terms')} />
        <ListRow icon="doc" title={t('settings.privacyPolicy')} onPress={() => go('/settings/legal?doc=privacy')} />
      </ListGroup>

      <ListGroup>
        <ListRow icon="logout" title={t('settings.logout')} danger chevron={false} onPress={() => setDialog('logout')} />
      </ListGroup>

      <Text variant="caption" color="ink3" align="center">
        {t('settings.version', { version: Constants.expoConfig?.version ?? '1.0.0' })}
      </Text>

      <OptionSheet
        visible={sheet === 'language'}
        title={t('settings.language')}
        options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
        value={language}
        onClose={() => setSheet(null)}
        onPick={(code: AppLanguage) => {
          setLanguage(code);
          app.update({ language: code }, true);
        }}
      />
      <OptionSheet
        visible={sheet === 'theme'}
        title={t('settings.theme')}
        options={THEMES.map((m) => ({ value: m, label: t(`settings.themes.${m}`) }))}
        value={mode}
        onClose={() => setSheet(null)}
        onPick={(next: ThemeMode) => {
          setMode(next);
          app.update({ theme: next }, true);
        }}
      />

      <Dialog visible={dialog === 'archived'} onClose={() => setDialog(null)} title={t('settings.archived')} message={t('settings.archivedBody')} actions={<Button label={t('common:ok')} kind="outline" onPress={() => setDialog(null)} />} />
      <Dialog
        visible={dialog === 'logout'}
        onClose={loggingOut ? undefined : () => setDialog(null)}
        title={t('settings.logoutTitle')}
        message={t('settings.logoutBody')}
        actions={
          <>
            <Button label={t('settings.logout')} kind="dangerSoft" icon="logout" loading={loggingOut} onPress={() => void logout()} />
            <Button label={t('common:cancel')} kind="outline" disabled={loggingOut} onPress={() => setDialog(null)} />
          </>
        }
      />
    </Screen>
  );
}

// P6 Settings → Contact us: a published support address and a form. Works for restricted and banned accounts.
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';

import { settingsApi } from '@/api/settings';
import { TicketForm } from '@/features/profile/TicketForm';
import { SUPPORT_EMAIL } from '@/features/profile/settings';
import { ListGroup, ListRow, Screen, SectionLabel, Text, TopBar } from '@/ui';

export default function P6ContactUs() {
  const { t } = useTranslation('profile');
  return (
    <Screen header={<TopBar title={t('contact.title')} back />} scroll contentStyle={{ paddingHorizontal: 20, paddingTop: 8, gap: 20 }}>
      <Text color="ink2">{t('contact.intro')}</Text>
      <ListGroup>
        <ListRow icon="mail" title={SUPPORT_EMAIL} sub={t('contact.emailSub')} onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {})} />
      </ListGroup>
      <View>
        <SectionLabel>{t('contact.form')}</SectionLabel>
        <TicketForm withEmail submit={(subject, text, email) => settingsApi.contact(subject, text, email)} submitLabel={t('contact.submit')} />
      </View>
    </Screen>
  );
}

// P6 Settings → Grievance Officer: the officer's name and contact details, and a complaint form with a ticket number.
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';

import { settingsApi } from '@/api/settings';
import { TicketForm } from '@/features/profile/TicketForm';
import { QueryGate, useMeta } from '@/features/profile/shared';
import { ListGroup, ListRow, Screen, SectionLabel, SkeletonList, Text, TopBar } from '@/ui';

export default function P6GrievanceOfficer() {
  const { t } = useTranslation('profile');
  const meta = useMeta();
  return (
    <Screen header={<TopBar title={t('grievance.title')} back />} scroll contentStyle={{ paddingHorizontal: 20, paddingTop: 8, gap: 20 }}>
      <Text color="ink2">{t('grievance.intro')}</Text>
      <QueryGate query={meta} skeleton={<SkeletonList count={3} height={54} style={{ padding: 0 }} />}>
        {(m) => (
          <ListGroup label={t('grievance.officer')}>
            <ListRow icon="user" title={m.grievanceOfficer.name} sub={t('grievance.role')} />
            <ListRow icon="mail" title={m.grievanceOfficer.email} sub={t('grievance.emailSub')} onPress={() => void Linking.openURL(`mailto:${m.grievanceOfficer.email}`).catch(() => {})} />
            <ListRow icon="home" title={t('grievance.address')} sub={m.grievanceOfficer.address} />
          </ListGroup>
        )}
      </QueryGate>
      <View>
        <SectionLabel>{t('grievance.form')}</SectionLabel>
        <TicketForm submit={(subject, text) => settingsApi.grievance(subject, text)} submitLabel={t('grievance.submit')} />
      </View>
      <Text variant="caption" color="ink3">
        {t('grievance.note')}
      </Text>
    </Screen>
  );
}

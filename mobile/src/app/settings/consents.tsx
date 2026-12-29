// P6 Settings → My consents: every consent, withdrawn or given again in one tap.
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { settingsApi, type Consent } from '@/api/settings';
import { QueryGate, fmtDate, qk, showError } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { useAuth } from '@/state/auth';
import { queryClient } from '@/state/query';
import { toast } from '@/state/ui';
import { Card, EmptyState, Screen, SkeletonList, Text, Toggle, TopBar } from '@/ui';

export default function P6MyConsents() {
  const { t } = useTranslation('profile');
  const online = useOnline();
  const consents = useQuery({ queryKey: qk.consents, queryFn: settingsApi.consents });

  const change = useMutation({
    mutationFn: (v: { key: string; granted: boolean }) => settingsApi.setConsent(v.key, v.granted),
    onMutate: (v) => {
      const before = queryClient.getQueryData<Consent[]>(qk.consents);
      queryClient.setQueryData<Consent[]>(qk.consents, (old) => old?.map((c) => (c.key === v.key ? { ...c, granted: v.granted, at: new Date().toISOString() } : c)));
      return { before };
    },
    onSuccess: (_d, v) => {
      toast(v.granted ? t('consents.given') : t('consents.withdrawn'), 'success');
      void queryClient.invalidateQueries({ queryKey: qk.consents });
      // Some consents are needed to use the app: the session decides what happens next.
      void useAuth.getState().refreshBootstrap();
    },
    onError: (e, _v, ctx) => {
      queryClient.setQueryData(qk.consents, ctx?.before);
      showError(e);
    },
  });

  return (
    <Screen header={<TopBar title={t('consents.title')} back />} scroll contentStyle={{ paddingHorizontal: 16, paddingTop: 8, gap: 12 }}>
      <Text color="ink2" style={{ marginBottom: 4 }}>
        {t('consents.intro')}
      </Text>
      <QueryGate query={consents} skeleton={<SkeletonList count={3} height={96} style={{ padding: 0 }} />}>
        {(items) =>
          items.length ? (
            items.map((item) => (
              <Card key={item.key} style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Text weight="bold" style={{ flex: 1 }}>
                    {item.title}
                  </Text>
                  <Toggle value={item.granted} disabled={!online || change.isPending} accessibilityLabel={`${item.title}: ${item.granted ? t('consents.on') : t('consents.off')}`} onChange={(granted) => change.mutate({ key: item.key, granted })} />
                </View>
                <Text variant="label" weight="regular" color="ink2">
                  {item.description}
                </Text>
                <Text variant="caption" color="ink3">
                  {item.granted ? (item.at ? t('consents.givenOn', { date: fmtDate(item.at) }) : t('consents.on')) : item.at ? t('consents.withdrawnOn', { date: fmtDate(item.at) }) : t('consents.off')}
                </Text>
              </Card>
            ))
          ) : (
            <EmptyState icon="check" title={t('consents.empty')} message={t('consents.emptyBody')} style={{ flex: 0, paddingVertical: 32 }} />
          )
        }
      </QueryGate>
      <Text variant="caption" color="ink3" style={{ marginTop: 8 }}>
        {t('consents.note')}
      </Text>
    </Screen>
  );
}

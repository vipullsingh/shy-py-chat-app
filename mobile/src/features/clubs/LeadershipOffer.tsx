// K5: the club's leader has been away, and this admin is asked to lead. Nothing changes until they answer.
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { errorMessage } from '@/api/client';
import { clubsApi } from '@/api/clubs';
import type { Club } from '@/api/models';
import { useOnline } from '@/lib/online';
import { queryClient, toast } from '@/state';
import { useTheme } from '@/theme';
import { Button, Icon, Text } from '@/ui';

import { clubKeys } from './data';

export function LeadershipOffer({ club }: { club: Club }) {
  const { t } = useTranslation('clubs');
  const { c } = useTheme();
  const online = useOnline();
  const answer = useMutation({
    mutationFn: (accept: boolean) => clubsApi.answerLeadershipOffer(club.id, accept),
    onSuccess: (updated, accept) => {
      queryClient.setQueryData<Club>(clubKeys.one(club.id), updated);
      void queryClient.invalidateQueries({ queryKey: clubKeys.all });
      toast(accept ? t('offer.accepted', { name: club.name }) : t('offer.declined'), 'success');
    },
    onError: (e) => {
      toast(errorMessage(e, t('common:error.generic')), 'error');
      void queryClient.invalidateQueries({ queryKey: clubKeys.one(club.id) });
    },
  });
  if (!club.leadershipOffered) return null;
  return (
    <View style={{ marginHorizontal: 16, marginBottom: 8, borderRadius: 18, backgroundColor: c.accentSoft, padding: 12, gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Icon name="crown" size={20} color={c.accentInk} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text weight="bold" style={{ color: c.accentInk }} accessibilityRole="header">
            {t('offer.title')}
          </Text>
          <Text variant="caption" style={{ color: c.accentInk }}>
            {t('offer.body')}
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button label={t('offer.accept')} kind="outline" icon="crown" height={40} disabled={!online || answer.isPending} loading={answer.isPending && answer.variables === true} onPress={() => answer.mutate(true)} />
        <Button label={t('offer.decline')} kind="ghost" height={40} disabled={!online || answer.isPending} loading={answer.isPending && answer.variables === false} onPress={() => answer.mutate(false)} />
      </View>
    </View>
  );
}

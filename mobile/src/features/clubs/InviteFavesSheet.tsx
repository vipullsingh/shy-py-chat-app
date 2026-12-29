// "Invite your Faves" (K3 → K2): pick Faves and send them a club invite.
import { useMutation, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { clubsApi } from '@/api/clubs';
import { showError } from '@/features/chats/errors';
import { avatarUri } from '@/features/chats/format';
import { useOnline } from '@/lib/online';
import { toast } from '@/state/ui';
import { border, useTheme } from '@/theme';
import { Avatar, Button, EmptyState, ErrorRetry, Icon, Sheet, SkeletonList, Text } from '@/ui';

export function InviteFavesSheet({ clubId, clubName, visible, onClose }: { clubId: string; clubName: string; visible: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const online = useOnline();
  const [picked, setPicked] = useState<string[]>([]);
  const faves = useQuery({ queryKey: ['faves', 'mine', 'invite'], queryFn: clubsApi.faves, enabled: visible });
  const list = faves.data?.items ?? [];
  const invite = useMutation({
    mutationFn: () => clubsApi.invite(clubId, picked),
    onSuccess: () => {
      toast(t('invite.sent', { count: picked.length }), 'success');
      setPicked([]);
      onClose();
    },
    onError: (e) => showError(e),
  });
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('invite.title')}
      footer={list.length ? <Button label={picked.length ? t('invite.send', { count: picked.length }) : t('invite.pick')} icon="send" onPress={() => invite.mutate()} loading={invite.isPending} disabled={!picked.length || !online} /> : undefined}>
      <Text color="ink2" style={{ marginBottom: 12 }}>
        {t('invite.message', { name: clubName })}
      </Text>
      {faves.isLoading ? (
        <SkeletonList count={4} height={52} style={{ padding: 0 }} />
      ) : faves.isError ? (
        <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void faves.refetch()} style={{ flex: 0 }} />
      ) : list.length === 0 ? (
        <EmptyState
          icon="star"
          title={t('invite.emptyTitle')}
          message={t('invite.empty')}
          actionLabel={t('invite.emptyAction')}
          onAction={() => {
            onClose();
            router.navigate('/');
          }}
          style={{ flex: 0 }}
        />
      ) : (
        <View style={{ gap: 4 }}>
          {list.map(({ user }) => {
            const on = picked.includes(user.id);
            return (
              <Pressable key={user.id} onPress={() => toggle(user.id)} accessibilityRole="checkbox" accessibilityLabel={user.nickname} accessibilityState={{ checked: on }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }}>
                <Avatar name={user.nickname} uri={avatarUri(user)} size={40} online={user.online} />
                <Text weight="medium" style={{ flex: 1 }} numberOfLines={1}>
                  {user.nickname}
                </Text>
                <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: border.thin, borderColor: on ? c.primary : c.ink3, backgroundColor: on ? c.primary : c.surface, alignItems: 'center', justifyContent: 'center' }}>{on ? <Icon name="check" size={16} color={c.primaryInk} strokeWidth={2.6} /> : null}</View>
              </Pressable>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

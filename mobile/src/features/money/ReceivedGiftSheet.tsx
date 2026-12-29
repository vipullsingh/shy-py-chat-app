// A gift the person received, opened from Activity (M3) when it came with a note.
// The one place a gift note can be read again, reported (R1) and its sender blocked (R2).
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { moneyApi } from '@/api/money';
import { explain } from '@/features/profile/shared';
import { useUI } from '@/state/ui';
import { Button, ErrorRetry, ListRow, Sheet, Skeleton, Text } from '@/ui';

import { GiftArt, useGiftCatalogue } from './GiftArt';

export function ReceivedGiftSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useTranslation('money');
  const q = useQuery({ queryKey: ['received-gift', id], queryFn: () => moneyApi.receivedGift(id ?? ''), enabled: !!id });
  const catalogue = useGiftCatalogue(!!id);
  const item = q.data;
  const gift = item ? (catalogue.data ?? []).find((g) => g.id === item.giftId) : undefined;
  const from = item?.from;
  const name = from?.nickname ?? t('gift.someone');
  // Close first: the report and block sheets must not open on top of this one.
  const then = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <Sheet visible={!!id} onClose={onClose} title={t('gift.receivedTitle')} footer={<Button label={t('common:done')} kind="soft" onPress={onClose} />}>
      {q.isError ? (
        <ErrorRetry title={t('common:error.loadTitle')} message={explain(q.error)} retryLabel={t('common:retry')} onRetry={() => void q.refetch()} style={{ flex: 0, paddingVertical: 16 }} />
      ) : !item ? (
        <View style={{ alignItems: 'center', gap: 12, paddingVertical: 16 }}>
          <Skeleton width={72} height={72} radius={36} />
          <Skeleton width={200} height={18} />
        </View>
      ) : (
        <View style={{ gap: 12, paddingBottom: 8 }}>
          <View style={{ alignItems: 'center', gap: 10 }}>
            <GiftArt gift={gift} size={72} />
            <Text weight="bold" align="center">
              {gift ? t('gift.received', { name, gift: gift.name }) : t('gift.receivedPlain', { name })}
            </Text>
            {item.note ? (
              <Text color="ink2" align="center" accessibilityLabel={t('gift.noteLabel', { note: item.note })}>
                “{item.note}”
              </Text>
            ) : null}
          </View>
          {from ? (
            <View style={{ marginHorizontal: -16 }}>
              <ListRow icon="user" title={t('gift.viewProfile', { name })} onPress={() => then(() => router.push(`/user/${from.id}`))} />
              {item.note ? <ListRow icon="flag" title={t('gift.reportNote')} chevron={false} danger onPress={() => then(() => useUI.getState().openReport({ type: 'gift_note', id: item.id, userId: from.id, nickname: name }))} /> : null}
              <ListRow icon="block" title={t('gift.block', { name })} chevron={false} danger onPress={() => then(() => useUI.getState().openBlock({ userId: from.id, nickname: name }))} />
            </View>
          ) : null}
        </View>
      )}
    </Sheet>
  );
}

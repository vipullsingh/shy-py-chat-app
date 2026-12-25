// R2 Block. Opens when useUI().blockTarget is set; close with closeOverlay('block').
// Mounted once in src/app/_layout.tsx. Takes effect at once; the blocked person is not told.
import { useMutation } from '@tanstack/react-query';
import { router, usePathname } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { safetyApi } from '@/api/safety';
import { explain } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { useUI, type BlockTarget } from '@/state/ui';
import { useTheme } from '@/theme';
import { Button, Checkbox, Dialog, Icon, Text } from '@/ui';

import { afterBlock } from './actions';

export function BlockDialog() {
  const target = useUI((s) => s.blockTarget);
  if (!target) return null;
  return <BlockFlow key={target.userId} target={target} />;
}

function BlockFlow({ target }: { target: BlockTarget }) {
  const { t } = useTranslation('safety');
  const { c } = useTheme();
  const online = useOnline();
  const pathname = usePathname();
  const [alsoReport, setAlsoReport] = useState(false);
  const close = () => useUI.getState().closeOverlay('block');

  const block = useMutation({
    mutationFn: () => safetyApi.block(target.userId, alsoReport),
    onSuccess: () => {
      const wasInCallRoute = pathname.startsWith('/call');
      close();
      afterBlock(target.userId);
      useUI.getState().toast(t('block.done', { name: target.nickname }), 'success');
      // Leave that person's content: the caller decides, otherwise step back from their profile or call.
      if (target.onBlocked) target.onBlocked();
      else if (pathname === `/user/${target.userId}`) router.back();
      else if (wasInCallRoute) router.replace('/(tabs)' as never);
    },
  });

  return (
    <Dialog
      visible
      onClose={block.isPending ? undefined : close}
      top={
        <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.dangerSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="block" size={28} color={c.dangerInk} />
        </View>
      }
      title={t('block.title', { name: target.nickname })}
      message={t('block.body')}
      actions={
        <>
          <Button label={t('block.confirm')} kind="danger" icon="block" loading={block.isPending} disabled={!online} onPress={() => block.mutate()} />
          <Button label={t('common:cancel')} kind="outline" disabled={block.isPending} onPress={close} />
        </>
      }>
      <Text variant="caption" color="ink2" align="center">
        {t('block.note', { name: target.nickname })}
      </Text>
      <Checkbox label={t('block.alsoReport', { name: target.nickname })} value={alsoReport} onChange={setAlsoReport} />
      {block.isError ? (
        <Text variant="caption" color="dangerInk" align="center" accessibilityLiveRegion="polite">
          {explain(block.error)}
        </Text>
      ) : !online ? (
        <Text variant="caption" color="ink2" align="center">
          {t('common:offline')}
        </Text>
      ) : null}
    </Dialog>
  );
}

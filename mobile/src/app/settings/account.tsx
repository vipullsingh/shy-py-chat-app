// P9 Account. Spec: docs/screens/P9.md. Design: design/screens/light/P9-*.svg
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';

import { settingsApi, type Account, type AccountDevice, type SignInMethod } from '@/api/settings';
import { DeleteAccountFlow } from '@/features/profile/DeleteAccountFlow';
import { SignInMethodSheet, type MethodChange } from '@/features/profile/SignInMethodSheet';
import { QueryGate, fmtDate, go, qk, showError, timeAgo, usePlus } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { useAuth, useLimit } from '@/state/auth';
import { queryClient } from '@/state/query';
import { toast } from '@/state/ui';
import { useTheme } from '@/theme';
import { Button, Card, Dialog, Icon, ListGroup, ListRow, Screen, SkeletonList, Tag, Text, TopBar } from '@/ui';

const METHOD_ICON = { phone: 'phone', email: 'mail', google: 'globe', apple: 'device' } as const;

function Content({ account }: { account: Account }) {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const online = useOnline();
  const plus = usePlus();
  const days = useLimit('accountDeleteDays', 14);
  const me = useAuth((s) => s.bootstrap?.me ?? null);
  const [dialog, setDialog] = useState<'export' | 'break' | null>(null);
  const [exported, setExported] = useState<string | null>(null);
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const [device, setDevice] = useState<AccountDevice | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [method, setMethod] = useState<MethodChange | null>(null);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: qk.account });

  const logoutDevice = useMutation({
    mutationFn: (id: string) => settingsApi.logoutDevice(id),
    onSuccess: () => {
      setDevice(null);
      refresh();
      toast(t('account.deviceLoggedOut'), 'success');
    },
    onError: (e) => {
      setDevice(null);
      showError(e);
    },
  });
  const exportData = useMutation({
    mutationFn: () => settingsApi.exportData(),
    onSuccess: (res) => {
      const ready = res?.status === 'ready' && !!res.downloadUrl;
      setExportUrl(ready ? (res.downloadUrl ?? null) : null);
      setExported(ready ? t('account.exportReady', { date: res.expiresAt ? fmtDate(res.expiresAt) : '' }) : t('account.exportQueued'));
    },
    onError: (e) => {
      setDialog(null);
      showError(e);
    },
  });
  const takeBreak = useMutation({
    mutationFn: () => settingsApi.takeBreak(),
    // A break lasts until the next sign-in, so it ends this session.
    onSuccess: () => useAuth.getState().signOut({ remote: true }),
    onError: (e) => {
      setDialog(null);
      showError(e);
    },
  });
  const cancelDeletion = useMutation({
    mutationFn: () => settingsApi.cancelDeletion(),
    onSuccess: () => {
      queryClient.setQueryData(qk.account, (old: Account | undefined) => (old ? { ...old, deletion: null } : old));
      refresh();
      toast(t('account.deletionCancelled'), 'success');
    },
    onError: (e) => showError(e),
  });

  const methodLabel = (m: SignInMethod) => t(`account.method.${m.kind}`);
  const missing = (['phone', 'email'] as const).filter((k) => !account.methods.some((m) => m.kind === k));

  return (
    <>
      {account.deletion ? (
        <Card tone="danger" style={{ gap: 10 }} accessibilityLiveRegion="polite">
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
            <Icon name="calendar" size={22} color={c.dangerInk} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text weight="bold" color="dangerInk">
                {t('account.deletionTitle', { date: fmtDate(account.deletion.scheduledFor) })}
              </Text>
              <Text variant="caption" color="dangerInk">
                {t('account.deletionBody')}
              </Text>
            </View>
          </View>
          <Button label={t('account.cancelDeletion')} height={44} loading={cancelDeletion.isPending} disabled={!online} onPress={() => cancelDeletion.mutate()} />
        </Card>
      ) : null}

      <ListGroup label={t('account.methods')}>
        {account.methods.map((m) => (
          <ListRow
            key={m.kind}
            icon={METHOD_ICON[m.kind]}
            title={methodLabel(m)}
            sub={m.label}
            right={
              // The last way to sign in cannot be removed, so it shows its status instead.
              account.methods.length > 1 ? (
                <Button label={t('methods.remove')} kind="outline" height={36} disabled={!online} accessibilityLabel={t('methods.removeLabel', { method: methodLabel(m) })} onPress={() => setMethod({ action: 'remove', method: m })} />
              ) : (
                <Tag label={m.verified ? t('account.verified') : t('account.unverified')} tone={m.verified ? 'good' : 'muted'} icon={m.verified ? 'check' : undefined} />
              )
            }
          />
        ))}
        {missing.map((k) => (
          <ListRow
            key={k}
            icon={METHOD_ICON[k]}
            title={t(`account.method.${k}`)}
            sub={t('account.notAdded')}
            right={<Button label={t('methods.add')} kind="outline" height={36} disabled={!online} accessibilityLabel={t(k === 'email' ? 'methods.addEmail' : 'methods.addPhone')} onPress={() => setMethod({ action: 'add', kind: k })} />}
          />
        ))}
        <ListRow icon="help" title={t('account.changeMethod')} sub={t('account.changeMethodSub')} onPress={() => go('/settings/contact')} />
      </ListGroup>

      <ListGroup label={t('account.devices')}>
        {account.devices.map((d) => (
          <ListRow
            key={d.id}
            icon="device"
            title={d.model || d.platform}
            sub={d.current ? t('account.thisDevice') : t('account.lastSeen', { when: timeAgo(d.lastSeenAt) })}
            right={d.current ? undefined : <Button label={t('settings.logout')} kind="outline" height={36} disabled={!online} accessibilityLabel={t('account.logoutDevice', { device: d.model || d.platform })} onPress={() => setDevice(d)} />}
          />
        ))}
      </ListGroup>

      <ListGroup label={t('account.data')}>
        <ListRow icon="download" title={t('account.export')} sub={t('account.exportSub')} disabled={!online} onPress={() => setDialog('export')} />
        <ListRow icon="moon" title={t('account.break')} sub={t('account.breakSub')} disabled={!online} onPress={() => setDialog('break')} />
        {!account.deletion ? <ListRow icon="trash" title={t('account.delete')} sub={t('account.deleteSub', { days })} danger disabled={!online} onPress={() => setDeleting(true)} /> : null}
      </ListGroup>

      <Text variant="caption" color="ink3" style={{ marginHorizontal: 6 }}>
        {t('account.storeNote')}
      </Text>

      <Dialog
        visible={dialog === 'export'}
        onClose={() => {
          setDialog(null);
          setExported(null);
          setExportUrl(null);
        }}
        title={exportUrl ? t('account.exportReadyTitle') : exported ? t('account.exportDoneTitle') : t('account.export')}
        message={exported ?? t('account.exportBody')}
        actions={
          exported ? (
            <>
              {exportUrl ? <Button label={t('account.exportDownload')} icon="download" onPress={() => void Linking.openURL(exportUrl).catch(() => {})} /> : null}
              <Button
                label={t('common:done')}
                kind="outline"
                onPress={() => {
                  setDialog(null);
                  setExported(null);
                  setExportUrl(null);
                }}
              />
            </>
          ) : (
            <>
              <Button label={t('account.exportAction')} icon="download" loading={exportData.isPending} disabled={!online} onPress={() => exportData.mutate()} />
              <Button label={t('common:cancel')} kind="outline" disabled={exportData.isPending} onPress={() => setDialog(null)} />
            </>
          )
        }
      />
      <Dialog
        visible={dialog === 'break'}
        onClose={takeBreak.isPending ? undefined : () => setDialog(null)}
        title={t('account.breakTitle')}
        message={t('account.breakBody')}
        actions={
          <>
            <Button label={t('account.breakAction')} icon="moon" loading={takeBreak.isPending} disabled={!online} onPress={() => takeBreak.mutate()} />
            <Button label={t('common:cancel')} kind="outline" disabled={takeBreak.isPending} onPress={() => setDialog(null)} />
          </>
        }
      />
      <Dialog
        visible={!!device}
        onClose={() => setDevice(null)}
        title={t('account.logoutDeviceTitle', { device: device?.model || device?.platform || '' })}
        message={t('account.logoutDeviceBody')}
        actions={
          <>
            <Button label={t('settings.logout')} kind="dangerSoft" icon="logout" loading={logoutDevice.isPending} disabled={!online} onPress={() => device && logoutDevice.mutate(device.id)} />
            <Button label={t('common:cancel')} kind="outline" onPress={() => setDevice(null)} />
          </>
        }
      />
      <SignInMethodSheet change={method} onClose={() => setMethod(null)} methods={account.methods} myId={me?.id ?? ''} />
      <DeleteAccountFlow visible={deleting} onClose={() => setDeleting(false)} methods={account.methods} myId={me?.id ?? ''} nickname={me?.nickname ?? ''} hasPlus={plus} />
    </>
  );
}

export default function P9Account() {
  const { t } = useTranslation('profile');
  const account = useQuery({ queryKey: qk.account, queryFn: settingsApi.account });
  return (
    <Screen header={<TopBar title={t('account.title')} back />} scroll onRefresh={() => void account.refetch()} refreshing={account.isRefetching} contentStyle={{ paddingHorizontal: 20, paddingTop: 8, gap: 20 }}>
      <QueryGate query={account} skeleton={<SkeletonList count={6} height={64} style={{ padding: 0 }} />}>
        {(data) => <Content account={data} />}
      </QueryGate>
    </Screen>
  );
}

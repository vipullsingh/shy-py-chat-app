// R1 Report. Opens when useUI().reportTarget is set; close with closeOverlay('report').
// One sheet: reason → optional details → Send → confirmation with "Block this person too".
// Mounted once in src/app/_layout.tsx. ShyPy Plus is never offered from this flow.
import { useMutation } from '@tanstack/react-query';
import { router, usePathname } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, View } from 'react-native';

import { safetyApi, type ReportResult } from '@/api/safety';
import { explain, useMeta } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { useUI, type ReportTarget } from '@/state/ui';
import { useTheme } from '@/theme';
import { Button, Card, Field, Icon, Radio, Sheet, Text } from '@/ui';

import { afterBlock, leaveCurrentCall } from './actions';

// Used until /meta answers, so a report is never blocked by a slow reference call.
const FALLBACK_REASONS = ['underage', 'sexual', 'harassment', 'threat', 'self_harm', 'scam', 'personal_data', 'impersonation', 'other'];

export function ReportSheet() {
  const target = useUI((s) => s.reportTarget);
  if (!target) return null;
  return <ReportFlow key={`${target.type}:${target.id}`} target={target} />;
}

function ReportFlow({ target }: { target: ReportTarget }) {
  const { t } = useTranslation('safety');
  const { c } = useTheme();
  const online = useOnline();
  const pathname = usePathname();
  const meta = useMeta();
  const close = () => useUI.getState().closeOverlay('report');

  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [result, setResult] = useState<ReportResult | null>(null);
  const [blocked, setBlocked] = useState(false);

  const reasons = meta.data?.reportReasons.length ? meta.data.reportReasons : FALLBACK_REASONS.map((key) => ({ key, name: key }));
  const name = target.nickname;

  const send = useMutation({
    mutationFn: () => safetyApi.report({ target: { type: target.type, id: target.id }, reason: reason ?? 'other', details: details.trim() || undefined }),
    onMutate: () => {
      if (target.leaveCall) {
        leaveCurrentCall();
        if (pathname.startsWith('/call')) router.replace('/(tabs)' as never);
      }
    },
    onSuccess: (res) => setResult(res ?? { id: '' }),
  });

  const block = useMutation({
    mutationFn: () => safetyApi.block(target.userId ?? ''),
    onSuccess: () => {
      setBlocked(true);
      if (target.userId) {
        afterBlock(target.userId);
        if (pathname === `/user/${target.userId}`) router.back();
      }
    },
  });

  if (result) {
    const services = reason === 'self_harm' ? (result.supportServices?.length ? result.supportServices : (meta.data?.supportServices ?? [])) : [];
    return (
      <Sheet visible onClose={close} title={t('report.sentTitle')} footer={<Button label={t('common:done')} kind="outline" onPress={close} />}>
        <View style={{ gap: 14, paddingBottom: 8 }}>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
            <Icon name="shield" size={28} color={c.goodInk} />
            <Text color="ink2" style={{ flex: 1 }}>
              {t('report.sentBody')}
            </Text>
          </View>

          {services.length ? (
            <Card tone="muted" style={{ gap: 10 }}>
              <Text weight="bold">{t('report.supportTitle')}</Text>
              <Text variant="caption" color="ink2">
                {t('report.supportBody')}
              </Text>
              {services.map((s) => (
                <Pressable key={s.phone} onPress={() => void Linking.openURL(`tel:${s.phone.replace(/[^\d+]/g, '')}`).catch(() => {})} accessibilityRole="button" accessibilityLabel={t('report.callService', { name: s.name, phone: s.phone })} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Icon name="phone" size={20} color={c.primaryText} />
                  <View style={{ flex: 1 }}>
                    <Text weight="medium">{s.name}</Text>
                    <Text variant="label" color="primaryText">
                      {s.phone}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </Card>
          ) : null}

          {target.userId ? (
            blocked ? (
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 44 }} accessibilityLiveRegion="polite">
                <Icon name="check" size={20} color={c.goodInk} />
                <Text weight="medium" style={{ flex: 1 }}>
                  {name ? t('block.done', { name }) : t('block.doneNoName')}
                </Text>
              </View>
            ) : (
              <>
                <Button label={t('report.blockToo')} kind="dangerSoft" icon="block" height={48} loading={block.isPending} disabled={!online} onPress={() => block.mutate()} />
                {block.isError ? (
                  <Text variant="caption" color="dangerInk" accessibilityLiveRegion="polite">
                    {explain(block.error)}
                  </Text>
                ) : null}
              </>
            )
          ) : null}
        </View>
      </Sheet>
    );
  }

  return (
    <Sheet
      visible
      onClose={close}
      title={t('report.title')}
      footer={
        <View style={{ gap: 8 }}>
          {send.isError ? (
            <Text variant="caption" color="dangerInk" accessibilityLiveRegion="polite">
              {t('report.failed', { why: explain(send.error) })}
            </Text>
          ) : null}
          <Button label={send.isError ? t('report.sendAgain') : t('report.send')} kind="danger" icon="flag" loading={send.isPending} disabled={!reason || !online} onPress={() => send.mutate()} />
        </View>
      }>
      <View style={{ gap: 12, paddingBottom: 8 }}>
        <Text color="ink2">{name ? t(`report.from.${target.type}`, { name }) : t(`report.plain.${target.type}`)}</Text>

        <Text weight="bold" accessibilityRole="header">
          {t('report.whatsWrong')}
        </Text>
        <View accessibilityRole="radiogroup">
          {reasons.map((r) => (
            <Radio key={r.key} label={t(`reason.${r.key}`, { defaultValue: r.name })} value={reason === r.key} onChange={() => setReason(r.key)} />
          ))}
        </View>

        <Field label={t('report.details')} placeholder={t('report.detailsHint')} value={details} onChangeText={setDetails} multiline maxLength={500} counter height={88} />

        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
          <Icon name="lock" size={18} color={c.ink2} />
          <Text variant="caption" color="ink2" style={{ flex: 1 }}>
            {[target.type === 'message' ? t('report.attached') : null, name ? t('report.anonymous', { name }) : t('report.anonymousNoName'), target.leaveCall ? t('report.leavesCall') : null].filter(Boolean).join(' ')}
          </Text>
        </View>
      </View>
    </Sheet>
  );
}

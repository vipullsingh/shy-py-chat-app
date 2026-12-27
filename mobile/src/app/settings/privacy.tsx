// P7 Privacy. Spec: docs/screens/P7.md. Design: design/screens/light/P7-*.svg
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { settingsApi, type PrivacySettings } from '@/api/settings';
import { useSettings } from '@/features/profile/settings';
import { OptionSheet, QueryGate, openPlus, qk, useMeta, useMoneyEnabled, usePlus } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { useCall } from '@/state/call';
import { toast } from '@/state/ui';
import { Button, Checkbox, ListGroup, ListRow, Screen, Segments, Sheet, SkeletonList, Text, TopBar } from '@/ui';
import { useNames } from '@/features/onboarding/useMeta';

type Mode = PrivacySettings['topicStates']['mode'];

function StatesSheet({ visible, onClose, value, onSave }: { visible: boolean; onClose: () => void; value: PrivacySettings['topicStates']; onSave: (next: PrivacySettings['topicStates']) => void }) {
  const { t } = useTranslation('profile');
  const names = useNames();
  const meta = useMeta();
  const [mode, setMode] = useState<Mode>(value.mode);
  const [states, setStates] = useState<string[]>(value.states ?? []);
  const toggle = (s: string) => setStates((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));
  const needsPick = mode !== 'all' && !states.length;
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('privacy.states')}
      footer={
        <Button
          label={t('common:save')}
          disabled={needsPick}
          onPress={() => {
            onSave({ mode, states: mode === 'all' ? [] : states });
            onClose();
          }}
        />
      }>
      <View style={{ gap: 12, paddingBottom: 8 }}>
        <Segments
          options={[
            { value: 'all', label: t('privacy.statesAll') },
            { value: 'include', label: t('privacy.statesInclude') },
            { value: 'exclude', label: t('privacy.statesExclude') },
          ]}
          value={mode}
          onChange={setMode}
        />
        <Text variant="caption" color="ink2">
          {t(`privacy.statesHelp.${mode}`)}
        </Text>
        {mode !== 'all' ? (
          <View>
            {(meta.data?.states ?? states).map((s) => (
              <Checkbox key={s} label={names.state(s)} value={states.includes(s)} onChange={() => toggle(s)} />
            ))}
            {!meta.data && meta.isError ? <Button label={t('common:retry')} kind="outline" height={44} onPress={() => void meta.refetch()} /> : null}
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

export default function P7Privacy() {
  const { t } = useTranslation('profile');
  const online = useOnline();
  const plus = usePlus();
  const money = useMoneyEnabled();
  const inCall = useCall((s) => !!s.current);
  const privacy = useSettings<PrivacySettings>(qk.privacy, settingsApi.privacy, settingsApi.patchPrivacy, { plusReason: 'privateBrowsing' });
  const [sheet, setSheet] = useState<'talk' | 'message' | 'ring' | 'states' | null>(null);

  const statesValue = (p: PrivacySettings) => (p.topicStates.mode === 'all' || !p.topicStates.states?.length ? t('privacy.statesAllValue') : t(`privacy.statesValue.${p.topicStates.mode}`, { count: p.topicStates.states.length }));

  return (
    <Screen header={<TopBar title={t('privacy.title')} back />} scroll contentStyle={{ paddingHorizontal: 20, paddingTop: 8, gap: 20 }}>
      <QueryGate query={privacy.query} skeleton={<SkeletonList count={8} height={54} style={{ padding: 0 }} />}>
        {(p) => (
          <>
            <ListGroup label={t('privacy.reach')}>
              <ListRow title={t('privacy.talk')} value={t(`privacy.who.${p.whoCanTalk}`)} disabled={!online} onPress={() => setSheet('talk')} />
              <ListRow title={t('privacy.message')} value={t(`privacy.who.${p.whoCanMessage}`)} disabled={!online} onPress={() => setSheet('message')} />
              <ListRow title={t('privacy.ring')} sub={t('privacy.ringSub')} value={t(`privacy.who.${p.whoCanRing}`)} disabled={!online} onPress={() => setSheet('ring')} />
              <ListRow title={t('privacy.states')} value={statesValue(p)} disabled={!online} onPress={() => setSheet('states')} />
            </ListGroup>

            <ListGroup label={t('privacy.see')}>
              <ListRow title={t('privacy.showOnline')} toggle={p.showOnline} disabled={!online} onToggle={(showOnline) => privacy.update({ showOnline })} />
              <ListRow title={t('privacy.showAge')} toggle={p.showAge} disabled={!online} onToggle={(showAge) => privacy.update({ showAge })} />
              <ListRow title={t('privacy.showGender')} toggle={p.showGender} disabled={!online} onToggle={(showGender) => privacy.update({ showGender })} />
              <ListRow title={t('privacy.showCallCount')} toggle={p.showCallCount} disabled={!online} onToggle={(showCallCount) => privacy.update({ showCallCount })} />
              <ListRow title={t('privacy.readReceipts')} sub={t('privacy.readReceiptsSub')} toggle={p.readReceipts} disabled={!online} onToggle={(readReceipts) => privacy.update({ readReceipts })} />
              <ListRow title={t('privacy.appearInSearch')} toggle={p.appearInSearch} disabled={!online} onToggle={(appearInSearch) => privacy.update({ appearInSearch })} />
              <ListRow
                title={t('privacy.privateBrowsing')}
                sub={t('privacy.privateBrowsingSub')}
                tag={t('common:plus')}
                toggle={plus && p.privateBrowsing}
                disabled={!online}
                onToggle={(privateBrowsing) => {
                  if (plus) privacy.update({ privateBrowsing });
                  // Private browsing needs Plus: offer it instead of switching on (never during a call).
                  else if (!money || inCall || !openPlus('privateBrowsing')) toast(t('errors.plusRequired'));
                }}
              />
            </ListGroup>

            <Text variant="caption" color="ink3" style={{ marginHorizontal: 6 }}>
              {t('privacy.note')}
            </Text>

            <OptionSheet visible={sheet === 'talk'} title={t('privacy.talk')} value={p.whoCanTalk} onClose={() => setSheet(null)} onPick={(whoCanTalk) => privacy.update({ whoCanTalk })} options={(['everyone', 'faves', 'none'] as const).map((v) => ({ value: v, label: t(`privacy.who.${v}`) }))} />
            <OptionSheet visible={sheet === 'message'} title={t('privacy.message')} value={p.whoCanMessage} onClose={() => setSheet(null)} onPick={(whoCanMessage) => privacy.update({ whoCanMessage })} options={(['everyone', 'called', 'none'] as const).map((v) => ({ value: v, label: t(`privacy.who.${v}`) }))} />
            <OptionSheet visible={sheet === 'ring'} title={t('privacy.ring')} value={p.whoCanRing} onClose={() => setSheet(null)} onPick={(whoCanRing) => privacy.update({ whoCanRing })} options={(['faves', 'none'] as const).map((v) => ({ value: v, label: t(`privacy.who.${v}`) }))} />
            {sheet === 'states' ? <StatesSheet visible onClose={() => setSheet(null)} value={p.topicStates} onSave={(topicStates) => privacy.update({ topicStates })} /> : null}
          </>
        )}
      </QueryGate>
    </Screen>
  );
}

// K3 Create club. Spec: docs/screens/K3.md. Design: design/screens/light/K3-*.svg
import { useMutation } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { ApiError } from '@/api/client';
import { clubsApi, type ClubAccess, type RoomStarters } from '@/api/clubs';
import { uploadsApi } from '@/api/uploads';
import { describeError, showError } from '@/features/chats/errors';
import { clubKeys } from '@/features/clubs/data';
import { OptionList, OptionSheet } from '@/features/clubs/OptionSheet';
import { languageName, useMeta , useNames } from '@/features/onboarding/useMeta';
import { useOnline } from '@/lib/online';
import { queryClient, toast, useIsPlus, useLimit } from '@/state';
import { border, useTheme } from '@/theme';
import { Button, Card, Checkbox, Cover, Dialog, Field, Icon, IconButton, Screen, SectionLabel, Skeleton, Text, TopBar } from '@/ui';

const STEPS = ['basics', 'access', 'rules'] as const;
const ACCESS: ClubAccess[] = ['public', 'request', 'private'];
const STARTERS: RoomStarters[] = ['members', 'admins', 'leader'];

function Stepper({ step }: { step: number }) {
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('create.stepA11y', { step: step + 1, total: 3, name: t(`create.steps.${STEPS[step]}`) })} style={{ flexDirection: 'row', paddingHorizontal: 32, paddingTop: 8, paddingBottom: 16 }}>
      {STEPS.map((key, i) => {
        const on = i <= step;
        return (
          <View key={key} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
            {i > 0 ? <View style={{ position: 'absolute', top: 13, right: '50%', width: '100%', height: 2, backgroundColor: on ? c.primary : c.line }} /> : null}
            <View style={{ width: 28, height: 28, borderRadius: 14, borderWidth: border.thin, borderColor: on ? c.primary : c.ink3, backgroundColor: on ? c.primary : c.surface, alignItems: 'center', justifyContent: 'center' }}>
              {i < step ? (
                <Icon name="check" size={16} color={c.primaryInk} strokeWidth={2.6} />
              ) : (
                <Text variant="label" weight="bold" allowFontScaling={false} style={{ color: on ? c.primaryInk : c.ink2 }}>
                  {i + 1}
                </Text>
              )}
            </View>
            <Text size={12.5} weight={i === step ? 'bold' : 'medium'} color={i === step ? 'primaryText' : 'ink2'} numberOfLines={1}>
              {t(`create.steps.${key}`)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export default function K3CreateClub() {
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const names = useNames();
  const online = useOnline();
  const isPlus = useIsPlus();
  const meta = useMeta();
  const freeClubs = useLimit('freeClubsLed', 1);
  const plusClubs = useLimit('plusClubsLed', 5);
  const maxCustom = useLimit('clubCustomRulesMax', 5);
  const nameMin = useLimit('clubNameMin', 3);
  const nameMax = useLimit('clubNameMax', 40);
  const descMax = useLimit('clubDescMax', 300);
  const ruleMax = useLimit('clubRuleMax', 140);

  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [descError, setDescError] = useState<string | null>(null);
  const [cover, setCover] = useState<{ uri: string; uploadId: string | null; state: 'uploading' | 'ok' | 'in_review' | 'failed' } | null>(null);
  const [language, setLanguage] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [picker, setPicker] = useState<'language' | 'category' | null>(null);
  const [access, setAccess] = useState<ClubAccess>('public');
  const [starters, setStarters] = useState<RoomStarters>('admins');
  const [preset, setPreset] = useState<string[]>([]);
  const [custom, setCustom] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [block, setBlock] = useState<{ kind: 'limit' | 'not_eligible'; message: string } | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  const trimmed = name.trim();
  const basicsOk = trimmed.length >= nameMin && trimmed.length <= nameMax && !!language && !!category && cover?.state !== 'uploading';
  const dirty = !!(trimmed || description.trim() || cover || custom.length);

  const pickCover = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, allowsEditing: true, aspect: [16, 9] });
      const uri = res.canceled ? null : res.assets?.[0]?.uri;
      if (!uri) return;
      setCover({ uri, uploadId: null, state: 'uploading' });
      try {
        const up = await uploadsApi.image(uri, 'cover');
        setCover({ uri, uploadId: up.uploadId, state: up.status });
      } catch (e) {
        setCover({ uri, uploadId: null, state: 'failed' });
        showError(e, { message: e instanceof ApiError && e.code === 'content_rejected' ? t('create.coverRejected') : undefined });
      }
    } catch {
      toast(t('create.coverFailed'), 'error');
    }
  };

  const create = useMutation({
    mutationFn: () => clubsApi.create({ name: trimmed, description: description.trim(), coverUploadId: cover?.uploadId ?? undefined, language: language ?? 'en', category: category ?? '', access, roomStarters: starters, rules: [...preset, ...custom] }),
    onSuccess: (club) => {
      queryClient.setQueryData(clubKeys.one(club.id), club);
      void queryClient.invalidateQueries({ queryKey: clubKeys.lists });
      // Replace the form with the new club and offer to invite Faves there.
      router.replace({ pathname: '/club/[id]', params: { id: club.id, invite: '1' } });
    },
    onError: (e) => {
      if (!(e instanceof ApiError)) return showError(e);
      const reason = typeof e.details.reason === 'string' ? e.details.reason : '';
      if (e.code === 'content_rejected') {
        const field = typeof e.details.field === 'string' ? e.details.field : 'name';
        setStep(0);
        if (field === 'description') setDescError(reason ? t('create.descRejectedWhy', { reason }) : t('create.descRejected'));
        else setNameError(reason ? t('create.nameRejectedWhy', { reason }) : t('create.nameRejected'));
      } else if (e.code === 'validation') {
        setStep(0);
        const d = e.details as Record<string, unknown>;
        if (d.name) setNameError(String(d.name));
        if (d.description) setDescError(String(d.description));
        if (!d.name && !d.description) showError(e);
      } else if (e.code === 'limit_reached') setBlock({ kind: 'limit', message: isPlus ? t('create.limitPlus', { count: plusClubs }) : t('create.limitFree', { count: freeClubs, plus: plusClubs }) });
      else if (e.code === 'not_eligible') setBlock({ kind: 'not_eligible', message: t(`create.notEligible.${['account_age', 'rating', 'restricted'].includes(reason) ? reason : 'other'}`) });
      else if (e.code === 'restricted') setBlock({ kind: 'not_eligible', message: t('create.notEligible.restricted') });
      else showError(e, { message: describeError(e) });
    },
  });

  const close = () => (dirty ? setConfirmClose(true) : router.back());
  const back = () => (step === 0 ? close() : setStep(step - 1));
  const addCustom = () => {
    const rule = draft.trim();
    if (!rule || custom.length >= maxCustom) return;
    setCustom([...custom, rule]);
    setDraft('');
  };

  const header = (
    <>
      <TopBar title={t('create.title')} sub={t('create.stepOf', { step: step + 1, total: 3 })} close={step === 0} back={step > 0} onBack={back} />
      <Stepper step={step} />
    </>
  );
  const footer =
    step === 0 ? (
      <Button label={t('create.nextAccess')} onPress={() => setStep(1)} disabled={!basicsOk} />
    ) : step === 1 ? (
      <Button label={t('create.nextRules')} onPress={() => setStep(2)} />
    ) : (
      <Button label={t('create.create')} onPress={() => create.mutate()} loading={create.isPending} disabled={!online || !basicsOk} />
    );

  return (
    <Screen modal scroll padded header={header} footer={footer}>
      {step === 0 ? (
        <View style={{ gap: 18 }}>
          <Pressable onPress={() => void pickCover()} accessibilityRole="button" accessibilityLabel={cover ? t('create.changeCover') : t('create.addCover')} style={{ borderRadius: 18, overflow: 'hidden' }}>
            {cover ? (
              <View>
                <Cover seed={trimmed || 'club'} uri={cover.uri} height={120} radius={18} />
                <View style={{ position: 'absolute', left: 10, bottom: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: c.surface }}>
                    <Icon name={cover.state === 'failed' ? 'warn' : cover.state === 'ok' ? 'check' : 'clock'} size={14} color={cover.state === 'failed' ? c.dangerInk : c.ink2} />
                    <Text variant="caption" weight="semibold" color={cover.state === 'failed' ? 'dangerInk' : 'ink2'}>
                      {t(`create.cover.${cover.state}`)}
                    </Text>
                  </View>
                </View>
              </View>
            ) : (
              <View style={{ minHeight: 96, borderRadius: 18, borderWidth: border.thin, borderStyle: 'dashed', borderColor: c.ink3, backgroundColor: c.surface, flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="image" size={22} color={c.primaryText} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text weight="bold" color="primaryText">
                    {t('create.addCover')}
                  </Text>
                  <Text variant="caption" color="ink2">
                    {t('create.coverHint')}
                  </Text>
                </View>
              </View>
            )}
          </Pressable>
          <Field
            label={t('create.name')}
            placeholder={t('create.namePlaceholder')}
            value={name}
            onChangeText={(v) => {
              setName(v);
              setNameError(null);
            }}
            maxLength={nameMax}
            counter
            error={nameError}
            help={t('create.nameHelp')}
            autoCapitalize="words"
          />
          <Field
            label={t('create.description')}
            placeholder={t('create.descriptionPlaceholder')}
            value={description}
            onChangeText={(v) => {
              setDescription(v);
              setDescError(null);
            }}
            maxLength={descMax}
            counter
            multiline
            height={96}
            error={descError}
          />
          {meta.isLoading ? (
            <Skeleton height={52} radius={16} />
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              <Field label={t('create.language')} placeholder={t('create.choose')} value={language ? languageName(meta.data, language) : ''} onPress={() => setPicker('language')} rightIcon="down" style={{ flexGrow: 1, flexBasis: 150 }} />
              <Field label={t('create.category')} placeholder={t('create.choose')} value={names.clubCategory(category)} onPress={() => setPicker('category')} rightIcon="down" style={{ flexGrow: 1, flexBasis: 150 }} />
            </View>
          )}
          {meta.isError ? <Button label={t('create.reloadOptions')} kind="outline" height={40} onPress={() => void meta.refetch()} /> : null}
          <Card tone="muted" style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Icon name="info" size={22} color={c.ink2} />
            <Text variant="label" weight="regular" color="ink2" style={{ flex: 1 }}>
              {t('create.limitInfo', { free: freeClubs, plus: plusClubs })}
            </Text>
          </Card>
        </View>
      ) : step === 1 ? (
        <View style={{ gap: 22 }}>
          <View>
            <SectionLabel>{t('create.whoCanJoin')}</SectionLabel>
            <Card padding={12}>
              <OptionList options={ACCESS.map((a) => ({ value: a, label: t(`access.${a}.title`), sub: t(`access.${a}.sub`) }))} value={access} onChange={setAccess} />
            </Card>
          </View>
          <View>
            <SectionLabel>{t('create.whoCanStartRooms')}</SectionLabel>
            <Card padding={12}>
              <OptionList options={STARTERS.map((s) => ({ value: s, label: t(`starters.${s}`) }))} value={starters} onChange={setStarters} />
            </Card>
          </View>
        </View>
      ) : (
        <View style={{ gap: 22 }}>
          <View>
            <SectionLabel>{t('create.presetRules')}</SectionLabel>
            <Card padding={12}>
              {(meta.data?.presetClubRules ?? []).length === 0 ? (
                <Text color="ink2">{t('create.noPresets')}</Text>
              ) : (
                (meta.data?.presetClubRules ?? []).map((rule) => <Checkbox key={rule} label={names.clubRule(rule)} value={preset.includes(rule)} onChange={(on) => setPreset(on ? [...preset, rule] : preset.filter((r) => r !== rule))} />)
              )}
            </Card>
          </View>
          <View>
            <SectionLabel>{t('create.customRules', { count: custom.length, max: maxCustom })}</SectionLabel>
            <View style={{ gap: 8 }}>
              {custom.map((rule, i) => (
                <View key={`${i}-${rule}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 16, borderWidth: border.hairline, borderColor: c.line, backgroundColor: c.surface, paddingLeft: 14 }}>
                  <Text style={{ flex: 1, paddingVertical: 10 }}>{rule}</Text>
                  <IconButton icon="close" label={t('create.removeRule', { rule })} size={18} color={c.ink2} onPress={() => setCustom(custom.filter((_, j) => j !== i))} />
                </View>
              ))}
              {custom.length < maxCustom ? (
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                  <Field placeholder={t('create.customPlaceholder')} value={draft} onChangeText={setDraft} maxLength={ruleMax} onSubmitEditing={addCustom} returnKeyType="done" style={{ flex: 1 }} />
                  <Button label={t('common:add')} kind="soft" height={52} full={false} onPress={addCustom} disabled={!draft.trim()} />
                </View>
              ) : (
                <Text variant="caption" color="ink2">
                  {t('create.customFull', { max: maxCustom })}
                </Text>
              )}
            </View>
          </View>
          <Text variant="caption" color="ink2">
            {t('create.safetyNote')}
          </Text>
        </View>
      )}

      <OptionSheet visible={picker === 'language'} onClose={() => setPicker(null)} title={t('create.language')} options={(meta.data?.languages ?? []).map((l) => ({ value: l.code, label: l.name, sub: l.nativeName !== l.name ? l.nativeName : undefined }))} value={language} onChange={setLanguage} />
      <OptionSheet visible={picker === 'category'} onClose={() => setPicker(null)} title={t('create.category')} options={(meta.data?.clubCategories ?? []).map((k) => ({ value: k.key, label: names.clubCategory(k.key) }))} value={category} onChange={setCategory} />

      <Dialog
        visible={!!block}
        onClose={() => setBlock(null)}
        title={block?.kind === 'limit' ? t('create.limitTitle') : t('create.notEligibleTitle')}
        message={block?.message}
        actions={
          <>
            {block?.kind === 'limit' && !isPlus ? (
              <Button
                label={t('create.seePlus')}
                kind="outline"
                icon="crown"
                onPress={() => {
                  setBlock(null);
                  router.push('/plus');
                }}
              />
            ) : null}
            <Button label={t('common:ok')} kind="ghost" onPress={() => setBlock(null)} />
          </>
        }
      />
      <Dialog
        visible={confirmClose}
        onClose={() => setConfirmClose(false)}
        title={t('create.discardTitle')}
        message={t('create.discardMessage')}
        actions={
          <>
            <Button
              label={t('create.discard')}
              kind="outline"
              onPress={() => {
                setConfirmClose(false);
                router.back();
              }}
            />
            <Button label={t('create.keepEditing')} kind="ghost" onPress={() => setConfirmClose(false)} />
          </>
        }
      />
    </Screen>
  );
}

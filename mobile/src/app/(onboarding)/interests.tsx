// O7 Languages and interests. Spec: docs/screens/O7.md. Design: design/screens/light/O7-*.svg
// At least one language with a level, an optional home state, and 3-15 interests (or skip them).
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { ApiError } from '@/api/client';
import type { Lang } from '@/api/models';
import { onboardingApi } from '@/api/onboarding';
import { advance, recoverStep, STEP_NUMBER } from '@/features/onboarding/flow';
import { PickerSheet } from '@/features/onboarding/PickerSheet';
import { OnboardingShell } from '@/features/onboarding/Shell';
import { useMeta , useNames } from '@/features/onboarding/useMeta';
import { currentLanguage } from '@/i18n';
import { useOnline } from '@/lib/online';
import { useLimit } from '@/state/auth';
import { border, useTheme } from '@/theme';
import { Button, Chip, ErrorRetry, Field, Icon, IconButton, SectionLabel, Skeleton, Text } from '@/ui';

const LEVELS: Lang['level'][] = ['fluent', 'good', 'learning'];

export default function O7Interests() {
  const { c, radius } = useTheme();
  const { t } = useTranslation('onboarding');
  const names = useNames();
  const online = useOnline();
  const meta = useMeta();
  const minInterests = useLimit('interestsMin', 3);
  const maxInterests = useLimit('interestsMax', 15);
  const maxLanguages = useLimit('languagesMax', 5);

  // Start with the language the app is shown in. The person can change or remove it.
  const [languages, setLanguages] = useState<Lang[]>(() => [{ code: currentLanguage(), level: 'fluent' }]);
  const [state, setState] = useState<string | null>(null);
  const [interests, setInterests] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [langOpen, setLangOpen] = useState(false);
  const [stateOpen, setStateOpen] = useState(false);
  const [busy, setBusy] = useState<'continue' | 'skip' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const needle = q.trim().toLowerCase();
  const allLanguages = meta.data?.languages ?? [];
  const langLabel = (code: string) => {
    const l = allLanguages.find((x) => x.code === code);
    return l ? (l.name === l.nativeName ? l.name : `${l.name} · ${l.nativeName}`) : code.toUpperCase();
  };
  const unusedLanguages = languages.length >= maxLanguages ? [] : allLanguages.filter((l) => !languages.some((x) => x.code === l.code));
  const languageHits = needle ? unusedLanguages.filter((l) => l.name.toLowerCase().includes(needle) || l.nativeName.toLowerCase().includes(needle)) : [];
  const groups = (meta.data?.interestGroups ?? []).map((g) => ({ name: g.name, items: needle ? g.items.filter((i) => i.toLowerCase().includes(needle) || names.interest(i).includes(needle)) : g.items })).filter((g) => g.items.length);

  const addLanguage = (code: string) => setLanguages((list) => (list.some((l) => l.code === code) ? list : [...list, { code, level: 'good' }]));
  const toggleInterest = (name: string) => {
    setError(null);
    setInterests((list) => (list.includes(name) ? list.filter((i) => i !== name) : list.length >= maxInterests ? list : [...list, name]));
  };

  const submit = async (skipInterests: boolean) => {
    if (busy) return;
    if (!languages.length) return setError(t('interests.needLanguage'));
    if (!skipInterests && interests.length < minInterests) return setError(t('interests.needInterests', { min: minInterests }));
    setBusy(skipInterests ? 'skip' : 'continue');
    setError(null);
    try {
      const res = await onboardingApi.interests({ languages, state, interests: skipInterests ? [] : interests });
      await advance(res.onboardingStep);
    } catch (e) {
      if (recoverStep(e)) return;
      setError(e instanceof ApiError && e.isNetwork ? t('common:error.network') : t('common:error.generic'));
    } finally {
      setBusy(null);
    }
  };

  const footer = (
    <View style={{ gap: 6 }}>
      {error ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Icon name="warn" size={18} color={c.dangerInk} />
          <Text variant="label" color="dangerInk" style={{ flex: 1 }}>
            {error}
          </Text>
        </View>
      ) : null}
      <Button label={t('common:continue')} loading={busy === 'continue'} disabled={!online || busy === 'skip' || !meta.data} onPress={() => void submit(false)} />
      <Button kind="ghost" height={44} full label={t('interests.skip')} loading={busy === 'skip'} disabled={!online || busy === 'continue' || !meta.data} onPress={() => void submit(true)} accessibilityHint={t('interests.skipHint')} />
    </View>
  );

  if (meta.isError && !meta.data)
    return (
      <OnboardingShell step={STEP_NUMBER.interests} title={t('interests.title')} scroll={false}>
        <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void meta.refetch()} />
      </OnboardingShell>
    );

  return (
    <OnboardingShell step={STEP_NUMBER.interests} title={t('interests.title')} footer={footer}>
      <Field icon="search" placeholder={t('interests.search')} value={q} onChangeText={setQ} height={46} autoCorrect={false} rightIcon={q ? 'close' : undefined} onRightPress={() => setQ('')} rightLabel={t('interests.clearSearch')} />

      <View>
        <SectionLabel>{t('interests.languages')}</SectionLabel>
        <View style={{ gap: 10 }}>
          {languages.map((l) => (
            <View key={l.code} style={{ borderRadius: radius.card, backgroundColor: c.surface, borderWidth: border.hairline, borderColor: c.line, padding: 12, gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text weight="bold" style={{ flex: 1 }}>
                  {langLabel(l.code)}
                </Text>
                <IconButton icon="close" size={18} color={c.ink2} label={t('interests.removeLanguage', { name: langLabel(l.code) })} onPress={() => setLanguages((list) => list.filter((x) => x.code !== l.code))} style={{ marginVertical: -8, marginRight: -8 }} />
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={t('interests.levelFor', { name: langLabel(l.code) })}>
                {LEVELS.map((level) => (
                  <Chip key={level} label={t(`interests.levels.${level}`)} active={l.level === level} icon={l.level === level ? 'check' : undefined} height={32} onPress={() => setLanguages((list) => list.map((x) => (x.code === l.code ? { ...x, level } : x)))} />
                ))}
              </View>
            </View>
          ))}
          {languageHits.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {languageHits.map((l) => (
                <Chip key={l.code} icon="plus" label={langLabel(l.code)} onPress={() => { addLanguage(l.code); setQ(''); }} />
              ))}
            </View>
          ) : null}
          {meta.isLoading ? (
            <Skeleton height={44} radius={22} width={180} />
          ) : unusedLanguages.length ? (
            <Pressable onPress={() => setLangOpen(true)} accessibilityRole="button" accessibilityLabel={t('interests.addLanguage')} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
              <Icon name="plus" size={18} color="primaryText" />
              <Text weight="semibold" color="primaryText">
                {t('interests.addLanguage')}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <Field label={t('interests.state')} placeholder={t('interests.statePlaceholder')} value={names.state(state)} icon="pin" rightIcon="down" onPress={() => setStateOpen(true)} />
      {state ? (
        <Pressable onPress={() => setState(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('interests.clearState')} style={{ alignSelf: 'flex-start', marginTop: -8, minHeight: 32, justifyContent: 'center' }}>
          <Text variant="label" color="primaryText">
            {t('interests.clearState')}
          </Text>
        </Pressable>
      ) : null}

      <View>
        <SectionLabel
          right={
            <Text variant="caption" color={interests.length >= minInterests ? 'goodInk' : 'ink2'} weight="semibold">
              {interests.length >= maxInterests ? t('interests.maxReached', { max: maxInterests }) : t('interests.pickAtLeast', { min: minInterests })}
            </Text>
          }>
          {t('interests.count', { n: interests.length, max: maxInterests })}
        </SectionLabel>
        {meta.isLoading ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[90, 120, 80, 110, 96, 130, 84, 100].map((w, i) => (
              <Skeleton key={i} width={w} height={34} radius={17} />
            ))}
          </View>
        ) : groups.length ? (
          <View style={{ gap: 16 }}>
            {groups.map((g) => (
              <View key={g.name} style={{ gap: 8 }}>
                <Text variant="label" color="ink2">
                  {names.interestGroup(g.name)}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {g.items.map((item) => {
                    const on = interests.includes(item);
                    return <Chip key={item} label={names.interest(item)} active={on} icon={on ? 'check' : undefined} disabled={!on && interests.length >= maxInterests} onPress={() => toggleInterest(item)} />;
                  })}
                </View>
              </View>
            ))}
          </View>
        ) : (
          <Text color="ink2">{t('interests.noMatch', { q: q.trim() })}</Text>
        )}
      </View>

      <PickerSheet visible={langOpen} onClose={() => setLangOpen(false)} title={t('interests.addLanguage')} options={unusedLanguages.map((l) => ({ value: l.code, label: l.name, sub: l.nativeName !== l.name ? l.nativeName : undefined }))} onPick={addLanguage} searchPlaceholder={t('interests.searchLanguages')} emptyText={t('interests.nothingFound')} />
      <PickerSheet visible={stateOpen} onClose={() => setStateOpen(false)} title={t('interests.state')} options={(meta.data?.states ?? []).map((s) => ({ value: s, label: names.state(s) }))} value={state} onPick={setState} searchPlaceholder={t('interests.searchStates')} emptyText={t('interests.nothingFound')} />
    </OnboardingShell>
  );
}

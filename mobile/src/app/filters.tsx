// H2 Filters. Spec: docs/screens/H2.md. Design: design/screens/light/H2-*.svg
// A sheet over the feed (the route is a transparent modal). Language and category are free; state
// and age range need ShyPy Plus. Filters persist between sessions (src/features/home/filters.ts).
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { topicsApi, type FeedTab } from '@/api/topics';
import { AGE_MAX, AGE_MIN, NO_FILTERS, toQuery, useFilters, type Filters } from '@/features/home/filters';
import { useIsPlusMember } from '@/features/home/helpers';
import { PickerSheet } from '@/features/onboarding/PickerSheet';
import { useMeta , useNames } from '@/features/onboarding/useMeta';
import { useOnline } from '@/lib/online';
import { useTheme } from '@/theme';
import { Button, Chip, ChipFlow, IconButton, ListGroup, ListRow, SectionLabel, Sheet, Skeleton, Text } from '@/ui';

const SHOWN = 6;
const AGE_FROM = [18, 21, 25, 30, 35, 40, 50];
const AGE_TO = [21, 25, 30, 35, 40, 50, AGE_MAX];

function ChipPicker({ label, options, value, onChange, loading }: { label: string; options: { value: string; label: string }[]; value: string | null; onChange: (value: string | null) => void; loading: boolean }) {
  const { t } = useTranslation('home');
  const [all, setAll] = useState(false);
  // The selected chip always stays visible, even when it is past the first few.
  const selectedLate = value !== null && options.findIndex((o) => o.value === value) >= SHOWN;
  const shown = all || selectedLate ? options : options.slice(0, SHOWN);
  const hidden = options.length - shown.length;
  return (
    <View>
      <SectionLabel>{label}</SectionLabel>
      {loading ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {[72, 84, 68, 76, 90].map((w, i) => (
            <Skeleton key={i} width={w} height={34} radius={17} />
          ))}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {shown.map((o) => (
            <Chip key={o.value} label={o.label} active={o.value === value} icon={o.value === value ? 'check' : undefined} onPress={() => onChange(o.value === value ? null : o.value)} />
          ))}
          {hidden > 0 ? <Chip label={t('filters.more', { count: hidden })} tone="muted" onPress={() => setAll(true)} /> : null}
        </View>
      )}
    </View>
  );
}

export default function H2Filters() {
  const { c, radius } = useTheme();
  const { t } = useTranslation('home');
  const names = useNames();
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const plus = useIsPlusMember();
  const meta = useMeta();
  const saved = useFilters((s) => s.filters);
  const save = useFilters((s) => s.set);
  const [draft, setDraft] = useState<Filters>(saved);
  // The count is for the tab the person came from (H1 passes it), so Apply shows what they will actually get.
  const params = useLocalSearchParams<{ tab?: string }>();
  const tab: FeedTab = params.tab === 'new' || params.tab === 'faves' ? params.tab : 'foryou';
  const [stateOpen, setStateOpen] = useState(false);
  const [ageOpen, setAgeOpen] = useState(false);

  const count = useQuery({ queryKey: ['feed-count', tab, toQuery(draft, plus)], queryFn: () => topicsApi.feedCount(tab, toQuery(draft, plus)), staleTime: 15_000, enabled: online });
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));
  const apply = () => {
    save(draft);
    close();
  };
  const patch = (p: Partial<Filters>) =>
    setDraft((d) => {
      const next = { ...d, ...p };
      // "18 to 60+" is the same as no age filter.
      if (next.ageMax === null && (next.ageMin ?? AGE_MIN) <= AGE_MIN) next.ageMin = null;
      return next;
    });
  const needPlus = () => router.push('/plus');

  const ageLabel = draft.ageMin === null && draft.ageMax === null ? t('filters.anyAge') : t('filters.ageValue', { min: draft.ageMin ?? AGE_MIN, max: draft.ageMax === null || draft.ageMax >= AGE_MAX ? `${AGE_MAX}+` : draft.ageMax });
  const applyLabel = count.data ? t('filters.show', { count: count.data.count }) : t('filters.showPlain');

  return (
    <View style={{ flex: 1, justifyContent: 'flex-end' }}>
      <Pressable onPress={close} accessibilityRole="button" accessibilityLabel={t('common:close')} style={{ position: 'absolute', inset: 0, backgroundColor: c.scrim, opacity: c.scrimOpacity }} />
      <View accessibilityViewIsModal style={{ maxHeight: '90%', backgroundColor: c.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingBottom: insets.bottom + 12 }}>
        <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.ink3, opacity: 0.5, marginTop: 10 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 8, minHeight: 52 }}>
          <Text variant="title" size={20} style={{ flex: 1 }} accessibilityRole="header">
            {t('filters.title')}
          </Text>
          <IconButton icon="close" label={t('common:close')} onPress={close} color={c.ink2} />
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8, gap: 20 }}>
          <ChipPicker label={t('filters.language')} loading={meta.isLoading} value={draft.language} onChange={(language) => patch({ language })} options={(meta.data?.languages ?? []).map((l) => ({ value: l.code, label: l.name }))} />
          <ChipPicker label={t('filters.category')} loading={meta.isLoading} value={draft.category} onChange={(category) => patch({ category })} options={(meta.data?.categories ?? []).map((k) => ({ value: k.key, label: names.category(k.key) }))} />
          {meta.isError && !meta.data ? (
            <Button kind="soft" height={40} label={t('common:retry')} onPress={() => void meta.refetch()} />
          ) : null}

          <ListGroup>
            <ListRow icon="bolt" title={t('filters.availableNow')} toggle={draft.availableNow} onToggle={(availableNow) => patch({ availableNow })} />
            <ListRow icon="pin" title={t('filters.state')} tag={plus ? undefined : t('common:plus')} value={plus ? (names.state(draft.state) || t('filters.anyState')) : t('filters.anyState')} onPress={plus ? () => setStateOpen(true) : needPlus} />
            <ListRow icon="calendar" title={t('filters.age')} tag={plus ? undefined : t('common:plus')} value={plus ? ageLabel : t('filters.anyAge')} onPress={plus ? () => setAgeOpen(true) : needPlus} />
          </ListGroup>
          {!plus ? (
            <Pressable onPress={needPlus} accessibilityRole="button" accessibilityLabel={t('filters.plusNote')} style={{ minHeight: 32, justifyContent: 'center', marginTop: -10 }}>
              <Text variant="caption" color="ink2">
                {t('filters.plusNote')}
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>

        <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 12 }}>
          <Button kind="outline" label={t('common:reset')} full={false} onPress={() => setDraft(NO_FILTERS)} style={{ paddingHorizontal: 24 }} />
          <Button label={applyLabel} onPress={apply} loading={count.isFetching && !count.data} style={{ flex: 1 }} />
        </View>
      </View>

      <PickerSheet visible={stateOpen} onClose={() => setStateOpen(false)} title={t('filters.state')} value={draft.state ?? ''} onPick={(v) => patch({ state: v || null })} searchPlaceholder={t('filters.searchState')} options={[{ value: '', label: t('filters.anyState') }, ...(meta.data?.states ?? []).map((s) => ({ value: s, label: names.state(s) }))]} />
      <Sheet visible={ageOpen} onClose={() => setAgeOpen(false)} title={t('filters.age')} footer={<Button label={t('common:done')} onPress={() => setAgeOpen(false)} />}>
        <SectionLabel>{t('filters.ageFrom')}</SectionLabel>
        <ChipFlow options={AGE_FROM.map((a) => ({ value: String(a), label: String(a), disabled: draft.ageMax !== null && a >= draft.ageMax }))} value={[String(draft.ageMin ?? AGE_MIN)]} onToggle={(v) => patch({ ageMin: Number(v) })} />
        <SectionLabel style={{ marginTop: 18 }}>{t('filters.ageTo')}</SectionLabel>
        <ChipFlow options={AGE_TO.map((a) => ({ value: String(a), label: a >= AGE_MAX ? `${AGE_MAX}+` : String(a), disabled: a <= (draft.ageMin ?? AGE_MIN) }))} value={[String(draft.ageMax ?? AGE_MAX)]} onToggle={(v) => patch({ ageMax: Number(v) >= AGE_MAX ? null : Number(v) })} />
        <Button kind="ghost" height={44} full label={t('filters.anyAge')} onPress={() => patch({ ageMin: null, ageMax: null })} style={{ marginTop: 8 }} />
      </Sheet>
    </View>
  );
}

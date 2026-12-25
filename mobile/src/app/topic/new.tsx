// H3 New topic. Spec: docs/screens/H3.md. Design: design/screens/light/H3-*.svg
// Text with a rotating example, starter prompts (Wake me up adds a time), language, category,
// Allow calls and audience. Closing with text offers to save a draft.
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, TextInput, View } from 'react-native';

import { ApiError } from '@/api/client';
import type { Topic } from '@/api/models';
import { topicsApi } from '@/api/topics';
import { seedTopic } from '@/features/home/cache';
import { clockTime, useIsPlusMember } from '@/features/home/helpers';
import { PickerSheet } from '@/features/onboarding/PickerSheet';
import { categoryName, languageName, useMeta } from '@/features/onboarding/useMeta';
import { currentLanguage } from '@/i18n';
import { useOnline } from '@/lib/online';
import { prefs } from '@/lib/storage';
import { useConfig, useLimit, useMe } from '@/state/auth';
import { queryClient } from '@/state/query';
import { toast } from '@/state/ui';
import { useTheme } from '@/theme';
import { Button, Chip, ChipFlow, Dialog, EmptyState, Field, Icon, ListGroup, ListRow, Screen, SectionLabel, Sheet, Text, TopBar } from '@/ui';

const DRAFT_KEY = 'shypy.draft.topic';
const EXAMPLES = 5;
// Links, emails, phone numbers and social handles are not allowed in a topic.
const BLOCKED = [/(https?:\/\/|www\.)\S+/i, /\b[\w-]+\.(com|in|net|org|io|me|co|app|ly)\b/i, /\S+@\S+\.\S+/, /(\+?\d[\s-]?){8,}/, /(^|\s)@[\w.]{3,}/, /\b(insta|instagram|snap|snapchat|telegram|whatsapp|discord)\s*(id|:|-)/i];
/** Starter prompt -> the category it preselects. */
const PROMPT_CATEGORY: Record<string, string> = { advice: 'advice', language: 'language', chat: 'chat', story: 'stories', wake: 'chat' };
const HOURS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const MINUTES = ['00', '15', '30', '45'];

type Audience = { kind: 'everyone' } | { kind: 'faves' } | { kind: 'club'; clubId: string };
type Draft = { text: string; language: string; category: string; callsAllowed: boolean; audience: Audience; prompt: string | null };
type Wake = { hour: string; minute: string; pm: boolean };
type Problem = { kind: 'rejected' | 'limit' | 'restricted' | 'other'; message: string };

/** The next time the clock shows this hour and minute, as an RFC 3339 string. */
function nextTime(w: Wake): string {
  const d = new Date();
  d.setHours((Number(w.hour) % 12) + (w.pm ? 12 : 0), Number(w.minute), 0, 0);
  if (d.getTime() <= Date.now() + 60_000) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

export default function H3NewTopic() {
  const { c } = useTheme();
  const { t } = useTranslation('home');
  const online = useOnline();
  const params = useLocalSearchParams<{ text?: string; clubId?: string }>();
  const meta = useMeta();
  const me = useMe();
  const plus = useIsPlusMember();
  const config = useConfig();
  const minLen = useLimit('topicMin', 5);
  const maxLen = useLimit('topicMax', 280);
  const perDay = useLimit('freeTopicsPerDay', 5);
  const limitsOn = config.features?.limits !== false;
  const moneyOn = config.features?.money !== false;

  const [text, setText] = useState(typeof params.text === 'string' ? params.text.slice(0, maxLen) : '');
  const [language, setLanguage] = useState<string>(() => me?.languages?.[0]?.code ?? currentLanguage());
  const [category, setCategory] = useState('chat');
  const [callsAllowed, setCallsAllowed] = useState(true);
  const [audience, setAudience] = useState<Audience>(typeof params.clubId === 'string' && params.clubId ? { kind: 'club', clubId: params.clubId } : { kind: 'everyone' });
  const [prompt, setPrompt] = useState<string | null>(null);
  const [wake, setWake] = useState<Wake>({ hour: '7', minute: '00', pm: false });
  const [picker, setPicker] = useState<'language' | 'category' | 'audience' | 'wake' | null>(null);
  const [example, setExample] = useState(0);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState<'post' | 'promote' | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [held, setHeld] = useState<Topic | null>(null);
  const [closing, setClosing] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const dirty = useRef(false);

  const clubs = useQuery({ queryKey: ['clubs', 'mine', 'audience'], queryFn: topicsApi.myClubs, enabled: config.features?.clubs !== false, staleTime: 60_000 });
  const mine = useQuery({ queryKey: ['me-topics', 'today'], queryFn: async () => {
      const page = await topicsApi.mine();
      const midnight = new Date();
      midnight.setHours(0, 0, 0, 0);
      return page.items.filter((topic) => new Date(topic.createdAt).getTime() >= midnight.getTime()).length;
    }, enabled: limitsOn && !plus, staleTime: 30_000 });

  // Rotating example in the empty field.
  useEffect(() => {
    if (text) return;
    const timer = setInterval(() => setExample((i) => (i + 1) % EXAMPLES), 3500);
    return () => clearInterval(timer);
  }, [text]);

  // Bring back a saved draft, unless the screen was opened with text (search: "Post this as a topic").
  useEffect(() => {
    if (params.text) return;
    void prefs.getJSON<Draft>(DRAFT_KEY).then((d) => {
      if (!d?.text || dirty.current) return;
      setText(d.text.slice(0, maxLen));
      if (d.language) setLanguage(d.language);
      if (d.category) setCategory(d.category);
      setCallsAllowed(d.callsAllowed !== false);
      if (d.audience?.kind) setAudience(d.audience);
      setPrompt(d.prompt ?? null);
      toast(t('compose.draftRestored'));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trimmed = text.trim();
  const blocked = BLOCKED.some((re) => re.test(trimmed));
  const localError = trimmed.length < minLen ? t('compose.tooShort', { min: minLen }) : blocked ? t('compose.noContacts') : null;
  const canPost = !localError && online && !busy;
  const usedToday = mine.data ?? null;

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));
  const requestClose = () => {
    if (trimmed && !busy) setClosing(true);
    else leave();
    return true;
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', requestClose);
    return () => sub.remove();
  });

  const saveDraft = async () => {
    const draft: Draft = { text, language, category, callsAllowed, audience, prompt };
    await prefs.setJSON(DRAFT_KEY, draft);
    toast(t('compose.draftSaved'), 'success');
    setClosing(false);
    leave();
  };
  const discard = () => {
    void prefs.remove(DRAFT_KEY);
    setClosing(false);
    leave();
  };

  const pickPrompt = (key: string) => {
    dirty.current = true;
    const next = prompt === key ? null : key;
    setPrompt(next);
    if (next && PROMPT_CATEGORY[next]) setCategory(PROMPT_CATEGORY[next]);
    if (next === 'wake') {
      setCallsAllowed(true);
      setPicker('wake');
    }
  };

  const post = async (thenPromote: boolean) => {
    setTouched(true);
    if (!canPost) return;
    setBusy(thenPromote ? 'promote' : 'post');
    setProblem(null);
    setFieldError(null);
    try {
      const topic = await topicsApi.create({
        text: trimmed,
        language,
        category,
        audience: audience.kind,
        clubId: audience.kind === 'club' ? audience.clubId : undefined,
        callsAllowed,
        wakeAt: prompt === 'wake' ? nextTime(wake) : undefined,
      });
      void prefs.remove(DRAFT_KEY);
      seedTopic(topic);
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
      void queryClient.invalidateQueries({ queryKey: ['me-topics'] });
      if (topic.status === 'held') setHeld(topic);
      else if (thenPromote) router.replace(`/topic/${topic.id}/promote`);
      else router.replace(`/topic/${topic.id}`);
    } catch (e) {
      if (!(e instanceof ApiError)) setProblem({ kind: 'other', message: t('common:error.generic') });
      else if (e.isNetwork) setProblem({ kind: 'other', message: t('common:error.network') });
      else if (e.code === 'content_rejected') setProblem({ kind: 'rejected', message: typeof e.details.reason === 'string' && e.details.reason ? t('compose.rejectedReason', { reason: e.details.reason }) : t('compose.rejected') });
      else if (e.code === 'limit_reached') {
        const time = clockTime(typeof e.details.resetsAt === 'string' ? e.details.resetsAt : null);
        setProblem({ kind: 'limit', message: time ? t('compose.limitAt', { count: perDay, time }) : t('compose.limit', { count: perDay }) });
      } else if (e.code === 'restricted') setProblem({ kind: 'restricted', message: t('compose.restricted') });
      else if (e.code === 'plus_required') router.push('/plus');
      else if (e.code === 'validation') {
        if (e.details.text !== undefined) setFieldError(t('compose.invalid'));
        else if (e.details.wakeAt !== undefined) setProblem({ kind: 'other', message: t('compose.wake.invalid') });
        else setProblem({ kind: 'other', message: t('compose.invalid') });
      } else setProblem({ kind: 'other', message: t('common:error.generic') });
    } finally {
      setBusy(null);
    }
  };

  // Held for review: the topic exists but is not public yet.
  if (held)
    return (
      <Screen header={<TopBar close title={t('compose.title')} onBack={leave} />} footer={<Button label={t('common:done')} onPress={leave} />}>
        <EmptyState icon="clock" title={t('compose.heldTitle')} message={t('compose.heldBody')} actionLabel={t('compose.heldView')} onAction={() => router.replace(`/topic/${held.id}`)} />
      </Screen>
    );

  const myClubs = clubs.data?.items ?? [];
  const audienceLabel = audience.kind === 'everyone' ? t('compose.audience.everyone') : audience.kind === 'faves' ? t('compose.audience.faves') : (myClubs.find((k) => k.id === audience.clubId)?.name ?? t('compose.audience.club'));
  const audienceValue = audience.kind === 'club' ? `club:${audience.clubId}` : audience.kind;
  const prompts = meta.data?.starterPrompts ?? [];

  return (
    <Screen
      scroll
      padded
      header={<TopBar close title={t('compose.title')} onBack={requestClose} />}
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {moneyOn ? <Button kind="outline" icon="megaphone" label={t('compose.promote')} full={false} loading={busy === 'promote'} disabled={!online || busy === 'post' || (touched && !!localError)} onPress={() => void post(true)} accessibilityHint={t('compose.promoteHint')} /> : null}
          <Button label={t('compose.post')} loading={busy === 'post'} disabled={!online || busy === 'promote' || (touched && !!localError)} onPress={() => void post(false)} style={{ flex: 1 }} />
        </View>
      }
      contentStyle={{ paddingTop: 4, gap: 18 }}>
      <Field
        inputRef={input}
        multiline
        height={132}
        value={text}
        onChangeText={(v) => {
          dirty.current = true;
          setText(v);
          setFieldError(null);
          if (problem?.kind === 'rejected') setProblem(null);
        }}
        onBlur={() => setTouched(true)}
        placeholder={t(`compose.examples.${example}`)}
        accessibilityLabel={t('compose.fieldLabel')}
        maxLength={maxLen}
        counter
        autoFocus
        error={fieldError ?? (touched ? localError : null)}
        help={t('compose.rules')}
      />

      {problem ? (
        <View style={{ padding: 14, borderRadius: 16, backgroundColor: problem.kind === 'limit' ? c.accentSoft : c.dangerSoft, gap: 10 }} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Icon name={problem.kind === 'limit' ? 'clock' : 'warn'} size={20} color={problem.kind === 'limit' ? c.accentInk : c.dangerInk} />
            <Text variant="label" weight="medium" color={problem.kind === 'limit' ? 'accentInk' : 'dangerInk'} style={{ flex: 1 }}>
              {problem.message}
            </Text>
          </View>
          {problem.kind === 'rejected' ? <Button kind="outline" height={36} icon="edit" label={t('compose.editTopic')} onPress={() => input.current?.focus()} /> : null}
          {problem.kind === 'limit' && moneyOn ? <Button kind="outline" height={36} icon="crown" label={t('compose.seePlus')} onPress={() => router.push('/plus')} /> : null}
          {problem.kind === 'restricted' ? <Button kind="outline" height={36} label={t('errors.seeWhy')} onPress={() => router.push('/restricted')} /> : null}
        </View>
      ) : null}

      {prompts.length ? (
        <View>
          <SectionLabel>{t('compose.prompts')}</SectionLabel>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {prompts.map((p) => (
              <Chip key={p.key} label={p.name} icon={p.key === 'wake' ? 'clock' : prompt === p.key ? 'check' : undefined} active={prompt === p.key} onPress={() => pickPrompt(p.key)} />
            ))}
          </View>
        </View>
      ) : null}

      <ListGroup>
        {prompt === 'wake' ? <ListRow icon="clock" title={t('compose.wake.row')} sub={t('compose.wake.sub')} value={clockTime(nextTime(wake))} onPress={() => setPicker('wake')} /> : null}
        <ListRow icon="globe" title={t('compose.language')} value={languageName(meta.data, language)} onPress={() => setPicker('language')} />
        <ListRow icon="book" title={t('compose.category')} value={categoryName(meta.data, category)} onPress={() => setPicker('category')} />
        <ListRow icon="mic" title={t('compose.allowCalls')} sub={t('compose.allowCallsSub')} toggle={callsAllowed} disabled={prompt === 'wake'} onToggle={(v) => { dirty.current = true; setCallsAllowed(v); }} />
        <ListRow icon="users" title={t('compose.audience.label')} value={audienceLabel} onPress={() => setPicker('audience')} />
      </ListGroup>

      {limitsOn && !plus && usedToday !== null ? (
        <Text variant="caption" color="ink2">
          {t('compose.used', { used: Math.min(usedToday, perDay), total: perDay })}
        </Text>
      ) : null}

      <PickerSheet visible={picker === 'language'} onClose={() => setPicker(null)} title={t('compose.language')} value={language} onPick={(v) => { dirty.current = true; setLanguage(v); }} options={(meta.data?.languages ?? []).map((l) => ({ value: l.code, label: l.name, sub: l.nativeName !== l.name ? l.nativeName : undefined }))} emptyText={t('common:error.network')} />
      <PickerSheet visible={picker === 'category'} onClose={() => setPicker(null)} title={t('compose.category')} value={category} onPick={(v) => { dirty.current = true; setCategory(v); }} options={(meta.data?.categories ?? []).map((k) => ({ value: k.key, label: k.name }))} emptyText={t('common:error.network')} />
      <PickerSheet
        visible={picker === 'audience'}
        onClose={() => setPicker(null)}
        title={t('compose.audience.label')}
        value={audienceValue}
        onPick={(v) => {
          dirty.current = true;
          setAudience(v === 'everyone' || v === 'faves' ? { kind: v } : { kind: 'club', clubId: v.slice(5) });
        }}
        options={[
          { value: 'everyone', label: t('compose.audience.everyone'), sub: t('compose.audience.everyoneSub') },
          { value: 'faves', label: t('compose.audience.faves'), sub: t('compose.audience.favesSub') },
          ...myClubs.map((k) => ({ value: `club:${k.id}`, label: k.name, sub: t('compose.audience.clubSub') })),
        ]}
      />
      <Sheet visible={picker === 'wake'} onClose={() => setPicker(null)} title={t('compose.wake.title')} footer={<Button label={t('compose.wake.set', { time: clockTime(nextTime(wake)) })} onPress={() => setPicker(null)} />}>
        <Text color="ink2" style={{ marginBottom: 14 }}>
          {t('compose.wake.body')}
        </Text>
        <SectionLabel>{t('compose.wake.hour')}</SectionLabel>
        <ChipFlow options={HOURS.map((h) => ({ value: h, label: h }))} value={[wake.hour]} onToggle={(hour) => setWake((w) => ({ ...w, hour }))} />
        <SectionLabel style={{ marginTop: 16 }}>{t('compose.wake.minute')}</SectionLabel>
        <ChipFlow options={MINUTES.map((m) => ({ value: m, label: m }))} value={[wake.minute]} onToggle={(minute) => setWake((w) => ({ ...w, minute }))} />
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
          <Chip label={t('compose.wake.am')} active={!wake.pm} icon={!wake.pm ? 'check' : undefined} onPress={() => setWake((w) => ({ ...w, pm: false }))} />
          <Chip label={t('compose.wake.pm')} active={wake.pm} icon={wake.pm ? 'check' : undefined} onPress={() => setWake((w) => ({ ...w, pm: true }))} />
        </View>
      </Sheet>

      <Dialog
        visible={closing}
        onClose={() => setClosing(false)}
        title={t('compose.closeTitle')}
        message={t('compose.closeBody')}
        actions={
          <>
            <Button label={t('compose.saveDraft')} onPress={() => void saveDraft()} />
            <Button kind="dangerSoft" height={48} label={t('compose.discard')} onPress={discard} />
            <Button kind="ghost" height={44} full label={t('compose.keepEditing')} onPress={() => setClosing(false)} />
          </>
        }
      />
    </Screen>
  );
}

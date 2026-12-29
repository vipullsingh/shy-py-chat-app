// P3 Edit profile. Spec: docs/screens/P3.md. Design: design/screens/light/P3-*.svg
import { useMutation, useQuery } from '@tanstack/react-query';
import { router, usePreventRemove } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { ApiError } from '@/api/client';
import type { Lang, Me } from '@/api/models';
import { profileApi, type AvatarInput, type MePatch } from '@/api/profile';
import { settingsApi } from '@/api/settings';
import { AvatarSheet, InterestsSheet, LanguagesSheet, WishlistSheet, pickImage } from '@/features/profile/EditSheets';
import { AVATAR_SHAPES, ProfileAvatar } from '@/features/profile/ProfileAvatar';
import { OptionSheet, QueryGate, daysUntil, explain, openPlus, qk, setMeCache, showError, useMeQuery, useMeta, useMoneyEnabled, usePlus } from '@/features/profile/shared';
import { useAfterSheet } from '@/lib/afterSheet';
import { useOnline } from '@/lib/online';
import { useLimit } from '@/state/auth';
import { queryClient } from '@/state/query';
import { toast } from '@/state/ui';
import { avatarPalette, border, useTheme } from '@/theme';
import { Button, Card, Cover, Dialog, Field, Icon, ListGroup, ListRow, Screen, SectionLabel, SkeletonList, Tag, Text, TopBar } from '@/ui';
import { useNames } from '@/features/onboarding/useMeta';

type Gender = Me['genderRaw'];
const GENDERS: Gender[] = ['woman', 'man', 'non_binary', 'na'];

type Draft = {
  nickname: string;
  bio: string;
  gender: Gender;
  showGender: boolean;
  state: string | null;
  showState: boolean;
  languages: Lang[];
  interests: string[];
  wishlist: string[];
  avatarShape: string | null;
  profileColor: string | null;
};

const fromMe = (me: Me, showGender: boolean): Draft => ({
  nickname: me.nickname,
  bio: me.bio ?? '',
  gender: me.genderRaw,
  showGender,
  state: me.stateRaw,
  // `state` is only present on my public profile while it is shared.
  showState: me.stateRaw ? me.state != null : true,
  languages: me.languages ?? [],
  interests: me.interests ?? [],
  wishlist: me.wishlist ?? [],
  avatarShape: me.avatarShape,
  profileColor: me.profileColor,
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function Photos({ me }: { me: Me }) {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const online = useOnline();
  const max = useLimit('photosMax', 5);
  const [remove, setRemove] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: async () => {
      const uri = await pickImage(false);
      if (!uri) return null;
      const up = await profileApi.upload(uri, 'photo');
      return profileApi.addPhoto(up.uploadId);
    },
    onSuccess: (next) => {
      if (!next) return;
      setMeCache(next);
      toast(t('edit.photoAdded'), 'success');
    },
    onError: (e) => showError(e),
  });
  const del = useMutation({
    mutationFn: (id: string) => profileApi.removePhoto(id),
    onSuccess: (next) => {
      setRemove(null);
      if (next) setMeCache(next);
    },
    onError: (e) => {
      setRemove(null);
      showError(e);
    },
  });

  const photos = me.photos ?? [];
  return (
    <View>
      <SectionLabel>{t('edit.photos', { count: photos.length, max })}</SectionLabel>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {photos.map((p, i) => (
          <View key={p.id} style={{ width: 96, gap: 4 }}>
            <Pressable onPress={() => setRemove(p.id)} accessibilityRole="button" accessibilityLabel={t('edit.photoLabel', { n: i + 1 }) + (p.status === 'in_review' ? `, ${t('edit.inReview')}` : p.status === 'rejected' ? `, ${t('edit.rejected')}` : '')} accessibilityHint={t('edit.photoRemoveHint')}>
              <Cover seed={p.id} uri={p.url} width={96} height={120} radius={16} blur={p.status === 'rejected'} />
              <View style={{ position: 'absolute', top: 6, right: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', borderWidth: border.hairline, borderColor: c.line }}>
                <Icon name="close" size={14} color={c.ink} />
              </View>
              {p.status !== 'ok' ? <Tag label={p.status === 'in_review' ? t('edit.inReview') : t('edit.rejected')} tone={p.status === 'in_review' ? 'accent' : 'danger'} icon={p.status === 'in_review' ? 'clock' : 'warn'} style={{ position: 'absolute', left: 6, bottom: 6 }} /> : null}
            </Pressable>
            {p.status === 'rejected' && p.reason ? (
              <Text variant="micro" color="dangerInk">
                {p.reason}
              </Text>
            ) : null}
          </View>
        ))}
        {photos.length < max ? (
          <Pressable
            onPress={() => add.mutate()}
            disabled={!online || add.isPending}
            accessibilityRole="button"
            accessibilityLabel={t('edit.addPhoto')}
            accessibilityState={{ disabled: !online || add.isPending, busy: add.isPending }}
            style={{ width: 96, height: 120, borderRadius: 16, borderWidth: border.thin, borderStyle: 'dashed', borderColor: c.ink3, alignItems: 'center', justifyContent: 'center', gap: 6, opacity: !online || add.isPending ? 0.5 : 1 }}>
            <Icon name={add.isPending ? 'clock' : 'plus'} size={24} color={c.ink2} />
            <Text variant="caption" color="ink2" align="center">
              {add.isPending ? t('edit.uploading') : t('edit.addPhoto')}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <Text variant="caption" color="ink3" style={{ marginTop: 8 }}>
        {t('edit.photosHelp')}
      </Text>
      <Dialog
        visible={!!remove}
        onClose={() => setRemove(null)}
        title={t('edit.removePhotoTitle')}
        actions={
          <>
            <Button label={t('common:remove')} kind="dangerSoft" icon="trash" loading={del.isPending} disabled={!online} onPress={() => remove && del.mutate(remove)} />
            <Button label={t('common:cancel')} kind="outline" onPress={() => setRemove(null)} />
          </>
        }
      />
    </View>
  );
}

function Form({ me, showGender }: { me: Me; showGender: boolean }) {
  const { t } = useTranslation('profile');
  const names = useNames();
  const { c } = useTheme();
  const online = useOnline();
  const meta = useMeta();
  const plus = usePlus();
  const money = useMoneyEnabled();
  const nicknameMin = useLimit('nicknameMin', 3);
  const nicknameMax = useLimit('nicknameMax', 20);
  const languagesMax = useLimit('languagesMax', 5);
  const wishlistMax = useLimit('wishlistMax', 20);
  const bioMax = useLimit('bioMax', 300);
  const interestsMax = useLimit('interestsMax', 15);
  const changeDays = useLimit('nicknameChangeDays', 14);

  const base = fromMe(me, showGender);
  const [draft, setDraft] = useState<Draft>(base);
  const [avatar, setAvatar] = useState<{ input: AvatarInput; preview: string | null; key: string | null; inReview?: boolean } | null>(null);
  const [sheet, setSheet] = useState<'avatar' | 'gender' | 'state' | 'languages' | 'interests' | 'wishlist' | null>(null);
  const afterSheet = useAfterSheet();
  const [leave, setLeave] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const dirty = !same(draft, base) || !!avatar;
  const [openedAt] = useState(() => Date.now());
  const nicknameLocked = !!me.nicknameChangeAt && new Date(me.nicknameChangeAt).getTime() > openedAt;
  const nicknameShort = draft.nickname.trim().length < nicknameMin;

  // Ask before leaving with unsaved changes (back button, gesture or hardware back).
  const [allowLeave, setAllowLeave] = useState(false);
  const disablePrevention = usePreventRemove(dirty && !allowLeave, () => setLeave(true));
  const close = () => {
    setAllowLeave(true);
    disablePrevention();
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/profile' as never);
  };

  const uploadAvatar = useMutation({
    mutationFn: async () => {
      const uri = await pickImage(true);
      if (!uri) return null;
      const up = await profileApi.upload(uri, 'avatar');
      return { input: { kind: 'photo', uploadId: up.uploadId } as AvatarInput, preview: up.url || uri, key: null, inReview: up.status === 'in_review' };
    },
    onSuccess: (next) => {
      if (next) setAvatar(next);
    },
    onError: (e) => showError(e),
  });

  const save = useMutation({
    mutationFn: () => {
      const patch: MePatch = {};
      if (draft.nickname.trim() !== base.nickname) patch.nickname = draft.nickname.trim();
      if (draft.bio.trim() !== base.bio) patch.bio = draft.bio.trim();
      if (draft.gender !== base.gender) patch.gender = draft.gender;
      if (draft.showGender !== base.showGender) patch.showGender = draft.showGender;
      if (draft.state !== base.state) patch.state = draft.state;
      if (draft.showState !== base.showState) patch.showState = draft.showState;
      if (!same(draft.languages, base.languages)) patch.languages = draft.languages;
      if (!same(draft.interests, base.interests)) patch.interests = draft.interests;
      if (!same(draft.wishlist, base.wishlist)) patch.wishlist = draft.wishlist;
      if (draft.avatarShape !== base.avatarShape) patch.avatarShape = draft.avatarShape;
      if (draft.profileColor !== base.profileColor) patch.profileColor = draft.profileColor;
      if (avatar) patch.avatar = avatar.input;
      return profileApi.patchMe(patch);
    },
    onMutate: () => {
      setFieldErrors({});
      setFailed(null);
    },
    onSuccess: (next) => {
      setMeCache(next);
      void queryClient.invalidateQueries({ queryKey: qk.privacy });
      toast(t('edit.saved'), 'success');
      close();
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        if (e.code === 'validation') {
          const details = Object.fromEntries(Object.entries(e.details).map(([k, v]) => [k, String(v)]));
          setFieldErrors(details);
          setFailed(Object.keys(details).some((k) => k === 'nickname' || k === 'bio') ? t('edit.fixFields') : e.message || t('edit.failed'));
          return;
        }
        if (e.code === 'limit_reached') {
          setFieldErrors({ nickname: t('edit.nicknameRule', { days: changeDays }) });
          setFailed(t('edit.fixFields'));
          return;
        }
        if (e.code === 'plus_required') {
          setFailed(explain(e));
          openPlus('profileStyle');
          return;
        }
      }
      setFailed(explain(e));
    },
  });

  const stateOptions = [{ value: '', label: t('edit.stateNone') }, ...(meta.data?.states ?? (base.state ? [base.state] : [])).map((s) => ({ value: s, label: names.state(s) }))];
  const langNames = draft.languages.map((l) => meta.data?.languages.find((m) => m.code === l.code)?.name ?? l.code.toUpperCase()).join(', ');
  const previewName = draft.nickname || me.nickname;
  const palette = avatarPalette.map(([bg]) => bg.toUpperCase());

  return (
    <Screen
      header={<TopBar title={t('edit.title')} back onBack={() => (dirty ? setLeave(true) : close())} />}
      scroll
      contentStyle={{ paddingHorizontal: 16, gap: 20, paddingTop: 8 }}
      footer={<Button label={failed ? t('edit.saveAgain') : t('common:save')} loading={save.isPending} disabled={!dirty || !online || nicknameShort || uploadAvatar.isPending} onPress={() => save.mutate()} />}>
      {failed ? (
        <Card tone="danger" style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }} accessibilityLiveRegion="polite">
          <Icon name="warn" size={20} color={c.dangerInk} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text weight="bold" color="dangerInk">
              {t('edit.failedTitle')}
            </Text>
            <Text variant="caption" color="dangerInk">
              {failed}
            </Text>
          </View>
        </Card>
      ) : null}

      <View style={{ alignItems: 'center', gap: 10 }}>
        <ProfileAvatar name={previewName} avatar={avatar ? { kind: avatar.input.kind, url: avatar.preview, key: avatar.key, status: 'ok' } : me.avatar} shape={draft.avatarShape} size={104} />
        {(avatar ? avatar.inReview : me.avatar.status === 'in_review') ? <Tag label={t('edit.inReview')} tone="accent" icon="clock" style={{ alignSelf: 'center' }} /> : null}
        {!avatar && me.avatar.status === 'rejected' ? <Tag label={t('edit.avatarRejected')} tone="danger" icon="warn" style={{ alignSelf: 'center' }} /> : null}
        <Button label={uploadAvatar.isPending ? t('edit.uploading') : t('edit.changeAvatar')} kind="soft" icon="camera" height={40} full={false} style={{ alignSelf: 'center' }} disabled={uploadAvatar.isPending} onPress={() => setSheet('avatar')} />
        {fieldErrors.avatar ? (
          <Text variant="caption" color="dangerInk">
            {fieldErrors.avatar}
          </Text>
        ) : null}
      </View>

      <Photos me={me} />

      <Field
        label={t('edit.nickname')}
        value={draft.nickname}
        onChangeText={(nickname) => set({ nickname })}
        maxLength={nicknameMax}
        counter
        editable={!nicknameLocked}
        autoCapitalize="none"
        autoCorrect={false}
        error={fieldErrors.nickname ?? (nicknameShort ? t('edit.nicknameShort', { min: nicknameMin }) : null)}
        help={nicknameLocked && me.nicknameChangeAt ? t('edit.nicknameLocked', { days: daysUntil(me.nicknameChangeAt) }) : t('edit.nicknameRule', { days: changeDays })}
      />

      <Field label={t('edit.bio')} placeholder={t('edit.bioHint')} value={draft.bio} onChangeText={(bio) => set({ bio })} multiline maxLength={bioMax} counter height={104} error={fieldErrors.bio ?? null} />

      <ListGroup>
        <ListRow title={t('edit.gender')} value={t(`gender.${draft.gender}`)} onPress={() => setSheet('gender')} />
        <ListRow title={t('edit.showGender')} sub={draft.gender === 'na' ? t('edit.showGenderNa') : undefined} toggle={draft.gender !== 'na' && draft.showGender} disabled={draft.gender === 'na'} onToggle={(showGender) => set({ showGender })} />
        <ListRow title={t('edit.state')} value={names.state(draft.state) || t('edit.stateNone')} onPress={() => setSheet('state')} />
        <ListRow title={t('edit.showState')} sub={t('edit.showStateSub')} toggle={!!draft.state && draft.showState} disabled={!draft.state} onToggle={(showState) => set({ showState })} />
      </ListGroup>

      <ListGroup>
        <ListRow title={t('edit.languages')} sub={langNames || t('edit.none')} onPress={() => setSheet('languages')} />
        <ListRow title={t('edit.interests')} value={t('edit.countOf', { count: draft.interests.length, max: interestsMax })} onPress={() => setSheet('interests')} />
        {money ? <ListRow title={t('edit.wishlist')} value={t('edit.giftCount', { count: draft.wishlist.length, max: wishlistMax })} onPress={() => setSheet('wishlist')} /> : null}
      </ListGroup>
      {fieldErrors.languages || fieldErrors.interests || fieldErrors.wishlist ? (
        <Text variant="caption" color="dangerInk" style={{ marginTop: -12 }}>
          {fieldErrors.languages ?? fieldErrors.interests ?? fieldErrors.wishlist}
        </Text>
      ) : null}

      {plus ? (
        <View style={{ gap: 12 }}>
          <SectionLabel right={<Tag label={t('common:plus')} tone="gold" icon="crown" />}>{t('edit.style')}</SectionLabel>
          <Text variant="label" color="ink2">
            {t('edit.shape')}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {AVATAR_SHAPES.map((shape) => {
              const on = (draft.avatarShape ?? 'circle') === shape;
              return (
                <Pressable key={shape} onPress={() => set({ avatarShape: shape === 'circle' ? null : shape })} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={t(`edit.shapes.${shape}`)} style={{ padding: 5, borderRadius: 16, borderWidth: border.control, borderColor: on ? c.primary : c.line, backgroundColor: on ? c.primarySoft : c.surface }}>
                  <ProfileAvatar name={previewName} shape={shape} size={44} />
                </Pressable>
              );
            })}
          </View>
          <Text variant="label" color="ink2">
            {t('edit.colour')}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Pressable
              onPress={() => set({ profileColor: null })}
              accessibilityRole="radio"
              accessibilityState={{ selected: !draft.profileColor }}
              accessibilityLabel={t('edit.colourDefault')}
              style={{ width: 48, height: 48, borderRadius: 24, borderWidth: border.control, borderColor: !draft.profileColor ? c.primary : c.line, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface2 }}>
              <Icon name={!draft.profileColor ? 'check' : 'close'} size={20} color={c.ink2} />
            </Pressable>
            {palette.map((hex, i) => {
              const on = draft.profileColor?.toUpperCase() === hex;
              return (
                <Pressable key={hex} onPress={() => set({ profileColor: hex })} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={t('edit.colourN', { n: i + 1 })} style={{ width: 48, height: 48, borderRadius: 24, borderWidth: border.control, borderColor: on ? c.primary : c.line, alignItems: 'center', justifyContent: 'center', backgroundColor: hex }}>
                  {on ? <Icon name="check" size={22} color={avatarPalette[i][1]} strokeWidth={2.6} /> : null}
                </Pressable>
              );
            })}
          </View>
          {fieldErrors.avatarShape || fieldErrors.profileColor ? (
            <Text variant="caption" color="dangerInk">
              {fieldErrors.avatarShape ?? fieldErrors.profileColor}
            </Text>
          ) : null}
        </View>
      ) : money ? (
        <ListGroup>
          <ListRow icon="sparkle" title={t('edit.style')} sub={t('edit.styleSub')} tag={t('common:plus')} onPress={() => openPlus('profileStyle')} />
        </ListGroup>
      ) : null}

      <AvatarSheet
        visible={sheet === 'avatar'}
        onClose={() => setSheet(null)}
        current={avatar ? avatar.key : me.avatar.kind === 'illustration' ? me.avatar.key : null}
        onPhoto={() => {
          setSheet(null);
          // Let the sheet close before the system picker opens.
          afterSheet(() => uploadAvatar.mutate());
        }}
        onIllustration={(key) => {
          setAvatar({ input: { kind: 'illustration', key }, preview: null, key });
          setSheet(null);
        }}
      />
      <OptionSheet visible={sheet === 'gender'} title={t('edit.gender')} options={GENDERS.map((g) => ({ value: g, label: t(`gender.${g}`) }))} value={draft.gender} onPick={(gender) => set({ gender })} onClose={() => setSheet(null)} />
      <OptionSheet visible={sheet === 'state'} title={t('edit.state')} options={stateOptions} value={draft.state ?? ''} onPick={(state) => set({ state: state || null })} onClose={() => setSheet(null)} />
      <LanguagesSheet visible={sheet === 'languages'} onClose={() => setSheet(null)} value={draft.languages} onChange={(languages) => set({ languages })} max={languagesMax} />
      <InterestsSheet visible={sheet === 'interests'} onClose={() => setSheet(null)} value={draft.interests} onChange={(interests) => set({ interests })} max={interestsMax} />
      <WishlistSheet visible={sheet === 'wishlist'} onClose={() => setSheet(null)} value={draft.wishlist} onChange={(wishlist) => set({ wishlist })} max={wishlistMax} />

      <Dialog
        visible={leave}
        onClose={() => setLeave(false)}
        title={t('edit.leaveTitle')}
        message={t('edit.leaveBody')}
        actions={
          <>
            <Button label={t('edit.keepEditing')} onPress={() => setLeave(false)} />
            <Button
              label={t('edit.discard')}
              kind="dangerSoft"
              onPress={() => {
                setLeave(false);
                close();
              }}
            />
          </>
        }
      />
    </Screen>
  );
}

export default function P3EditProfile() {
  const { t } = useTranslation('profile');
  const me = useMeQuery();
  // Gender visibility lives with the privacy settings; a hidden gender is null on the profile.
  const privacy = useQuery({ queryKey: qk.privacy, queryFn: settingsApi.privacy });
  const waiting = privacy.isPending && privacy.fetchStatus === 'fetching';
  if (me.data && !waiting) return <Form me={me.data} showGender={privacy.data?.showGender ?? me.data.gender != null} />;
  return (
    <Screen header={<TopBar title={t('edit.title')} back />}>
      <QueryGate query={me} skeleton={<SkeletonList count={5} height={64} />}>
        {() => <SkeletonList count={5} height={64} />}
      </QueryGate>
    </Screen>
  );
}

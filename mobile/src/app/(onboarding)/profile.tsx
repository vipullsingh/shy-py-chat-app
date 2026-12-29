// O6 Create profile. Spec: docs/screens/O6.md. Design: design/screens/light/O6-*.svg
// Avatar (photo, camera or a ShyPy illustration), nickname and gender. A real name and a face
// photo are never required.
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';

import { ApiError } from '@/api/client';
import { onboardingApi, uploadFile, type AvatarInput, type Gender } from '@/api/onboarding';
import { advance, fieldErrors, recoverStep, STEP_NUMBER } from '@/features/onboarding/flow';
import { ILLUSTRATION_KEYS, IllustrationAvatar } from '@/features/onboarding/Illustration';
import { OnboardingShell } from '@/features/onboarding/Shell';
import { useMeta } from '@/features/onboarding/useMeta';
import { useOnline } from '@/lib/online';
import { useLimit } from '@/state/auth';
import { border, useTheme } from '@/theme';
import { Avatar, Button, ChipFlow, Field, Icon, ListRow, Sheet, Tag, Text } from '@/ui';

const GENDERS: Gender[] = ['woman', 'man', 'non_binary', 'na'];
const LINK = /(https?:\/\/|www\.|\.(com|in|net|org|io|me|co)\b|@)/i;
const PHONE = /(\d[\s-]?){7,}/;

type Photo = { uri: string; uploadId: string; status: 'ok' | 'in_review' };

export default function O6Profile() {
  const { c } = useTheme();
  const { t } = useTranslation('onboarding');
  const online = useOnline();
  const meta = useMeta();
  const min = useLimit('nicknameMin', 2);
  const max = useLimit('nicknameMax', 20);
  const keys = meta.data?.illustrations?.length ? meta.data.illustrations : ILLUSTRATION_KEYS;

  const [artKey, setArtKey] = useState<string | null>(null);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [uploading, setUploading] = useState(false);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [nickname, setNickname] = useState('');
  const [gender, setGender] = useState<Gender | null>(null);
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedKey = artKey ?? keys[0];
  const name = nickname.trim();
  const nickError = name.length < min ? t('profile.nickShort', { min }) : name.length > max ? t('profile.nickLong', { max }) : LINK.test(name) || PHONE.test(name) ? t('profile.nickLinks') : null;
  const canContinue = !nickError && !!gender && !uploading;

  const pick = async (source: 'camera' | 'library') => {
    setSheet(false);
    setPhotoNote(null);
    try {
      if (source === 'camera') {
        // Camera access is asked here, at first use, never during O8.
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return setPhotoNote(t('profile.cameraDenied'));
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 };
      const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return;
      setUploading(true);
      const up = await uploadFile(asset.uri, 'avatar');
      setPhoto({ uri: asset.uri, uploadId: up.uploadId, status: up.status });
    } catch (e) {
      // A rejected photo falls back to the illustration and says why.
      setPhoto(null);
      if (e instanceof ApiError && e.code === 'content_rejected') setPhotoNote(t('profile.photoRejected', { reason: t(`profile.photoReason.${String(e.details.reasonCode)}`, { defaultValue: t('profile.photoRejectedDefault') }) }));
      else if (e instanceof ApiError && e.isNetwork) setPhotoNote(t('common:error.network'));
      else setPhotoNote(t('profile.photoFailed'));
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    setTouched(true);
    if (!canContinue || !gender || busy) return;
    setBusy(true);
    setServerError(null);
    setFormError(null);
    const avatar: AvatarInput = photo ? { kind: 'photo', uploadId: photo.uploadId } : { kind: 'illustration', key: selectedKey };
    try {
      const res = await onboardingApi.profile({ nickname: name, gender, avatar });
      await advance(res.onboardingStep);
    } catch (e) {
      if (recoverStep(e)) return;
      const fields = fieldErrors(e);
      if (fields.nickname) setServerError(t('profile.nickRejected'));
      else if (fields.avatar) {
        setPhoto(null);
        setPhotoNote(t('profile.photoRejected', { reason: t('profile.photoRejectedDefault') }));
      } else if (e instanceof ApiError && e.code === 'content_rejected') setServerError(t('profile.nickRejected'));
      else if (e instanceof ApiError && e.isNetwork) setFormError(t('common:error.network'));
      else setFormError(t('common:error.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <OnboardingShell
      step={STEP_NUMBER.profile}
      title={t('profile.title')}
      sub={t('profile.sub')}
      footer={
        <View style={{ gap: 8 }}>
          {formError ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="polite">
              <Icon name="warn" size={18} color={c.dangerInk} />
              <Text variant="label" color="dangerInk" style={{ flex: 1 }}>
                {formError}
              </Text>
            </View>
          ) : null}
          <Button label={t('common:continue')} loading={busy} disabled={!online || uploading || (touched && !canContinue)} onPress={() => void submit()} />
        </View>
      }>
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Pressable onPress={() => setSheet(true)} accessibilityRole="button" accessibilityLabel={t('profile.addPhoto')} style={{ opacity: uploading ? 0.6 : 1 }}>
          {photo ? <Avatar name={name || '?'} uri={photo.uri} size={108} ring={c.primary} /> : <IllustrationAvatar artKey={selectedKey} size={108} ring={c.primary} label={t('profile.illustration', { name: selectedKey })} />}
          <View style={{ position: 'absolute', right: 2, bottom: 2, width: 38, height: 38, borderRadius: 19, backgroundColor: c.primary, borderWidth: border.badge, borderColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="camera" size={18} color={c.primaryInk} />
          </View>
        </Pressable>
        {uploading ? (
          <Text variant="caption" color="ink2" accessibilityLiveRegion="polite">
            {t('profile.uploading')}
          </Text>
        ) : photo?.status === 'in_review' ? (
          <Tag label={t('profile.inReview')} tone="accent" icon="clock" style={{ alignSelf: 'center' }} />
        ) : null}
        {photo?.status === 'in_review' ? (
          <Text variant="caption" color="ink2" align="center">
            {t('profile.inReviewNote')}
          </Text>
        ) : null}
        {photoNote ? (
          <Text variant="caption" color="dangerInk" align="center" accessibilityRole="alert">
            {photoNote}
          </Text>
        ) : null}
        <Text variant="label" weight="regular" color="ink2" align="center">
          {t('profile.pickIllustration')}
        </Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }} accessibilityRole="radiogroup">
        {keys.map((k) => {
          const on = !photo && k === selectedKey;
          return (
            <Pressable
              key={k}
              onPress={() => {
                setArtKey(k);
                setPhoto(null);
                setPhotoNote(null);
              }}
              accessibilityRole="radio"
              accessibilityLabel={t('profile.illustration', { name: k })}
              accessibilityState={{ selected: on }}
              style={{ width: 56, height: 56, alignItems: 'center', justifyContent: 'center' }}>
              <IllustrationAvatar artKey={k} size={on ? 46 : 48} ring={on ? c.primary : undefined} />
            </Pressable>
          );
        })}
      </ScrollView>

      <Field
        label={t('profile.nickname')}
        placeholder={t('profile.nicknamePlaceholder')}
        value={nickname}
        onChangeText={(v) => {
          setNickname(v);
          setServerError(null);
        }}
        onBlur={() => setTouched(true)}
        maxLength={max}
        counter
        autoCapitalize="none"
        autoCorrect={false}
        error={serverError ?? (touched ? nickError : null)}
        help={t('profile.nicknameHelp')}
      />

      <View style={{ gap: 8 }}>
        <Text variant="label" color="ink2" style={{ marginLeft: 2 }}>
          {t('profile.gender')}
        </Text>
        <ChipFlow height={38} options={GENDERS.map((g) => ({ value: g, label: t(`profile.genders.${g}`) }))} value={gender ? [gender] : []} onToggle={setGender} />
        {touched && !gender ? (
          <Text variant="caption" color="dangerInk" accessibilityRole="alert">
            {t('profile.genderNeeded')}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="lock" size={16} color={c.ink3} />
          <Text variant="caption" color="ink2" style={{ flex: 1 }}>
            {t('profile.genderHidden')}
          </Text>
        </View>
      </View>

      <Sheet visible={sheet} onClose={() => setSheet(false)} title={t('profile.addPhoto')}>
        <ListRow icon="camera" title={t('profile.takePhoto')} onPress={() => void pick('camera')} chevron={false} />
        <ListRow icon="image" title={t('profile.choosePhoto')} onPress={() => void pick('library')} chevron={false} />
        {photo ? (
          <ListRow
            icon="trash"
            danger
            title={t('profile.removePhoto')}
            chevron={false}
            onPress={() => {
              setPhoto(null);
              setSheet(false);
            }}
          />
        ) : null}
        <Text variant="caption" color="ink2" style={{ marginTop: 8 }}>
          {t('profile.photoHint')}
        </Text>
      </Sheet>
    </OnboardingShell>
  );
}

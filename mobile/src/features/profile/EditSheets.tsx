// Pickers used by Edit profile (P3): avatar source, languages, interests and the gift wish list.
import * as ImagePicker from 'expo-image-picker';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import type { Lang } from '@/api/models';
import { GiftArt, useGiftCatalogue } from '@/features/money/GiftArt';
import { ILLUSTRATION_KEYS, IllustrationAvatar } from '@/features/onboarding/Illustration';
import { border, useTheme } from '@/theme';
import { Button, Chip, Coin, ErrorRetry, ListRow, SectionLabel, Sheet, Skeleton, Text } from '@/ui';

import { explain, fmtNum, useMeta } from './shared';
import { useNames } from '@/features/onboarding/useMeta';

/** Open the photo library. Resolves with a local URI, or null when the user backed out. */
export async function pickImage(square: boolean): Promise<string | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: square, aspect: square ? [1, 1] : undefined, quality: 0.8 });
  if (res.canceled || !res.assets?.length) return null;
  return res.assets[0].uri;
}

export function AvatarSheet({ visible, onClose, current, onPhoto, onIllustration }: { visible: boolean; onClose: () => void; current: string | null; onPhoto: () => void; onIllustration: (key: string) => void }) {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const meta = useMeta();
  const keys = meta.data?.illustrations?.length ? meta.data.illustrations : ILLUSTRATION_KEYS;
  return (
    <Sheet visible={visible} onClose={onClose} title={t('edit.avatarTitle')}>
      <View style={{ marginHorizontal: -16 }}>
        <ListRow icon="image" title={t('edit.avatarPhoto')} sub={t('edit.avatarPhotoSub')} onPress={onPhoto} />
      </View>
      <SectionLabel style={{ marginTop: 16 }}>{t('edit.avatarIllustration')}</SectionLabel>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingBottom: 12 }}>
        {keys.map((key) => (
          <Pressable key={key} onPress={() => onIllustration(key)} accessibilityRole="button" accessibilityLabel={t('edit.illustration', { name: key })} accessibilityState={{ selected: current === key }} style={{ padding: 3, borderRadius: 40, borderWidth: border.ring, borderColor: current === key ? c.primary : 'transparent' }}>
            <IllustrationAvatar artKey={key} size={56} />
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

const LEVELS: Lang['level'][] = ['learning', 'good', 'fluent'];

export function LanguagesSheet({ visible, onClose, value, onChange, max }: { visible: boolean; onClose: () => void; value: Lang[]; onChange: (next: Lang[]) => void; max: number }) {
  const { t } = useTranslation('profile');
  const meta = useMeta();
  const full = value.length >= max;
  const set = (code: string, level: Lang['level']) => {
    const has = value.find((l) => l.code === code);
    if (has?.level === level) onChange(value.filter((l) => l.code !== code));
    else if (has) onChange(value.map((l) => (l.code === code ? { code, level } : l)));
    else if (!full) onChange([...value, { code, level }]);
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={t('edit.languages')} footer={<Button label={t('common:done')} kind="soft" onPress={onClose} />}>
      <Text variant="caption" color="ink2" style={{ marginBottom: 8 }}>
        {t('edit.languagesHelp', { count: value.length, max })}
      </Text>
      {!meta.data ? (
        meta.isError ? (
          <ErrorRetry title={t('common:error.loadTitle')} message={explain(meta.error)} retryLabel={t('common:retry')} onRetry={() => void meta.refetch()} style={{ flex: 0, paddingVertical: 16 }} />
        ) : (
          <View style={{ gap: 10 }}>
            <Skeleton height={44} />
            <Skeleton height={44} />
            <Skeleton height={44} />
          </View>
        )
      ) : (
        <View style={{ gap: 14, paddingBottom: 8 }}>
          {meta.data.languages.map((lang) => {
            const mine = value.find((l) => l.code === lang.code);
            return (
              <View key={lang.code} style={{ gap: 6 }}>
                <Text weight={mine ? 'bold' : 'medium'}>
                  {lang.name} · {lang.nativeName}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {LEVELS.map((level) => (
                    <Chip key={level} label={t(`level.${level}`)} active={mine?.level === level} disabled={!mine && full} onPress={() => set(lang.code, level)} />
                  ))}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

export function InterestsSheet({ visible, onClose, value, onChange, max }: { visible: boolean; onClose: () => void; value: string[]; onChange: (next: string[]) => void; max: number }) {
  const { t } = useTranslation('profile');
  const names = useNames();
  const meta = useMeta();
  const full = value.length >= max;
  const toggle = (item: string) => {
    if (value.includes(item)) onChange(value.filter((v) => v !== item));
    else if (!full) onChange([...value, item]);
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={t('edit.interests')} footer={<Button label={t('common:done')} kind="soft" onPress={onClose} />}>
      <Text variant="caption" color="ink2" style={{ marginBottom: 8 }} accessibilityLiveRegion="polite">
        {t('edit.interestsCount', { count: value.length, max })}
      </Text>
      {!meta.data ? (
        meta.isError ? (
          <ErrorRetry title={t('common:error.loadTitle')} message={explain(meta.error)} retryLabel={t('common:retry')} onRetry={() => void meta.refetch()} style={{ flex: 0, paddingVertical: 16 }} />
        ) : (
          <View style={{ gap: 10 }}>
            <Skeleton height={34} />
            <Skeleton height={34} />
            <Skeleton height={34} />
          </View>
        )
      ) : (
        <View style={{ gap: 16, paddingBottom: 8 }}>
          {meta.data.interestGroups.map((group) => (
            <View key={group.name}>
              <SectionLabel>{names.interestGroup(group.name)}</SectionLabel>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {group.items.map((item) => (
                  <Chip key={item} label={names.interest(item)} active={value.includes(item)} disabled={full && !value.includes(item)} onPress={() => toggle(item)} />
                ))}
              </View>
            </View>
          ))}
        </View>
      )}
    </Sheet>
  );
}

export function WishlistSheet({ visible, onClose, value, onChange, max }: { visible: boolean; onClose: () => void; value: string[]; onChange: (next: string[]) => void; max: number }) {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const catalogue = useGiftCatalogue(visible);
  const full = value.length >= max;
  const toggle = (id: string) => {
    if (value.includes(id)) onChange(value.filter((v) => v !== id));
    else if (!full) onChange([...value, id]);
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={t('edit.wishlist')} footer={<Button label={t('common:done')} kind="soft" onPress={onClose} />}>
      <Text variant="caption" color="ink2" style={{ marginBottom: 10 }}>
        {t('edit.wishlistHelp')}
      </Text>
      {!catalogue.data ? (
        catalogue.isError ? (
          <ErrorRetry title={t('common:error.loadTitle')} message={explain(catalogue.error)} retryLabel={t('common:retry')} onRetry={() => void catalogue.refetch()} style={{ flex: 0, paddingVertical: 16 }} />
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} width="30%" height={104} radius={16} />
            ))}
          </View>
        )
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 8 }}>
          {catalogue.data.map((g) => {
            const on = value.includes(g.id);
            return (
              <Pressable
                key={g.id}
                onPress={() => toggle(g.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on, disabled: full && !on }}
                accessibilityLabel={g.name}
                style={{ width: '30%', flexGrow: 1, maxWidth: '32%', minHeight: 108, borderRadius: 16, borderWidth: on ? border.control : border.hairline, borderColor: on ? c.primary : c.line, backgroundColor: on ? c.primarySoft : c.surface, alignItems: 'center', justifyContent: 'center', padding: 6, gap: 4, opacity: full && !on ? 0.45 : 1 }}>
                <GiftArt gift={g} size={44} />
                <Text variant="caption" weight={on ? 'bold' : 'medium'} align="center" numberOfLines={2}>
                  {g.name}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Coin size={13} />
                  <Text variant="micro" color="accentInk">
                    {fmtNum(g.coins)}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

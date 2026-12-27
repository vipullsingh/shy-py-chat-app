// The About content of a club (K2): description, rules, language and leaders.
// Shown in a sheet for clubs you can see into, and as the whole page for private clubs.
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Club } from '@/api/models';
import { avatarUri, compact } from '@/features/chats/format';
import { languageName, useMeta, useNames } from '@/features/onboarding/useMeta';
import { useTheme } from '@/theme';
import { Icon, ListGroup, ListRow, SectionLabel, Text } from '@/ui';


export function ClubAbout({ club, onNavigate }: { club: Club; onNavigate?: () => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const meta = useMeta().data;
  const names = useNames();
  const facts: { icon: 'globe' | 'users' | 'lock' | 'sparkle'; text: string }[] = [
    { icon: 'globe', text: languageName(meta, club.language) },
    { icon: 'sparkle', text: names.clubCategory(club.category) },
    { icon: 'users', text: t('about.members', { count: club.memberCount, members: compact(club.memberCount) }) },
    { icon: 'lock', text: t(`access.${club.access}.title`) },
  ];
  return (
    <View style={{ gap: 20 }}>
      <Text color={club.description ? 'ink' : 'ink2'}>{club.description || t('about.noDescription')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {facts
          .filter((f) => f.text)
          .map((f) => (
            <View key={f.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 30, paddingHorizontal: 12, borderRadius: 15, backgroundColor: c.surface2 }}>
              <Icon name={f.icon} size={14} color={c.ink2} />
              <Text variant="label" weight="medium" color="ink2">
                {f.text}
              </Text>
            </View>
          ))}
      </View>
      <View>
        <SectionLabel>{t('about.rules')}</SectionLabel>
        {club.rules?.length ? (
          <View style={{ gap: 10 }}>
            {club.rules.map((rule, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
                <Text weight="black" color="primaryText" style={{ minWidth: 18 }}>
                  {i + 1}
                </Text>
                <Text style={{ flex: 1 }}>{names.clubRule(rule)}</Text>
              </View>
            ))}
          </View>
        ) : (
          <Text color="ink2">{t('about.noRules')}</Text>
        )}
      </View>
      {club.leaders?.length ? (
        <ListGroup label={t('about.leaders')}>
          {club.leaders.map((u, i) => (
            <ListRow
              key={u.id}
              title={u.nickname}
              tag={t(i === 0 ? 'role.leader' : 'role.admin')}
              tagTone={i === 0 ? 'gold' : 'soft'}
              avatar={{ name: u.nickname, uri: avatarUri(u), online: u.online }}
              onPress={() => {
                onNavigate?.();
                router.push(`/user/${u.id}`);
              }}
            />
          ))}
        </ListGroup>
      ) : null}
    </View>
  );
}

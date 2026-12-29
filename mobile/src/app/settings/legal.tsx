// P6 Settings → Help centre, Community rules, Terms and Privacy Policy as in-app text (?doc=help|rules|terms|privacy).
// The words live in the string files so both languages stay complete and the pages work offline.
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { go } from '@/features/profile/shared';
import { Button, Screen, Text, TopBar } from '@/ui';

const DOCS = ['help', 'rules', 'terms', 'privacy'] as const;
type Doc = (typeof DOCS)[number];

export default function P6LegalText() {
  const { t } = useTranslation('profile');
  const params = useLocalSearchParams<{ doc?: string }>();
  const doc: Doc = (DOCS as readonly string[]).includes(params.doc ?? '') ? (params.doc as Doc) : 'help';
  // Blocks are separated by blank lines; a block starting with "# " is a heading.
  const blocks = t(`legal.${doc}.body`).split('\n\n');
  return (
    <Screen header={<TopBar title={t(`legal.${doc}.title`)} back />} scroll contentStyle={{ paddingHorizontal: 16, paddingTop: 8, gap: 12 }}>
      {blocks.map((block, i) =>
        block.startsWith('# ') ? (
          <Text key={i} variant="heading" style={{ marginTop: i ? 8 : 0 }} accessibilityRole="header">
            {block.slice(2)}
          </Text>
        ) : (
          <Text key={i} color="ink2">
            {block}
          </Text>
        ),
      )}
      <View style={{ marginTop: 12, gap: 8 }}>
        <Text variant="caption" color="ink3">
          {t('legal.updated')}
        </Text>
        {doc === 'help' ? <Button label={t('settings.contact')} kind="outline" icon="mail" onPress={() => go('/settings/contact')} /> : null}
      </View>
    </Screen>
  );
}

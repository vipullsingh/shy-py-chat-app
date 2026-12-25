// Shared frame of the onboarding steps O4-O8: progress bar, heading, scrolling body, fixed footer.
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useTheme } from '@/theme';
import { Screen, Text } from '@/ui';

const STEPS = 5;

export function StepProgress({ step }: { step: number }) {
  const { c } = useTheme();
  const { t } = useTranslation('onboarding');
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('progress', { step, total: STEPS })} accessibilityValue={{ min: 0, max: STEPS, now: step }} style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6 }}>
      {Array.from({ length: STEPS }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i < step ? c.primary : c.surface2 }} />
      ))}
    </View>
  );
}

export function OnboardingShell({ step, title, sub, children, footer, scroll = true }: { step: number; title: string; sub?: string; children: ReactNode; footer?: ReactNode; scroll?: boolean }) {
  return (
    <Screen scroll={scroll} padded header={<StepProgress step={step} />} footer={footer} contentStyle={{ paddingTop: 18 }}>
      <Text variant="display" accessibilityRole="header">
        {title}
      </Text>
      {sub ? (
        <Text color="ink2" style={{ marginTop: 6 }}>
          {sub}
        </Text>
      ) : null}
      <View style={{ marginTop: 22, gap: 16, flex: scroll ? undefined : 1 }}>{children}</View>
    </Screen>
  );
}

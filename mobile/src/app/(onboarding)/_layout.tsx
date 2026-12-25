// Onboarding stack O2-O8. Progress is saved after each step, so the auth gate (src/lib/gate.ts)
// reopens the app on the saved step.
import { Stack } from 'expo-router';

import { useTheme } from '@/theme';

export default function OnboardingLayout() {
  const { c } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'slide_from_right' }} />;
}

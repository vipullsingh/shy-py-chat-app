import '@/i18n';

import { Poppins_400Regular } from '@expo-google-fonts/poppins/400Regular';
import { Poppins_500Medium } from '@expo-google-fonts/poppins/500Medium';
import { Poppins_600SemiBold } from '@expo-google-fonts/poppins/600SemiBold';
import { Poppins_700Bold } from '@expo-google-fonts/poppins/700Bold';
import { Poppins_800ExtraBold } from '@expo-google-fonts/poppins/800ExtraBold';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { IncomingRequestsTray } from '@/features/calls/IncomingRequestsTray';
import { MiniCallBar } from '@/features/calls/MiniCallBar';
import { MiniRoomBar } from '@/features/clubs/MiniRoomBar';
import { OutgoingRequestBar } from '@/features/calls/OutgoingRequestBar';
import { TalkRequestSheet } from '@/features/calls/TalkRequestSheet';
import { useToastBottom } from '@/features/calls/util';
import { GiftPickerSheet } from '@/features/money/GiftPickerSheet';
import { BlockDialog } from '@/features/safety/BlockDialog';
import { ReportSheet } from '@/features/safety/ReportSheet';
import { installCrashReporter } from '@/lib/crash';
import { useAuthGate } from '@/lib/gate';
import { useDeviceRegistration } from '@/lib/device';
import { useSocketLifecycle } from '@/realtime/socket';
import { useAuth } from '@/state/auth';
import { queryClient } from '@/state/query';
import { ThemeProvider, useTheme } from '@/theme';
import { OfflineBanner, ToastHost } from '@/ui';

installCrashReporter();
void SplashScreen.preventAutoHideAsync().catch(() => {});

// Keys must match `fontFamily` in the theme (font.app in design/tokens.json). Imported one weight at
// a time so the other thirteen Poppins files stay out of the bundle.
const FONTS = { Poppins_400Regular, Poppins_500Medium, Poppins_600SemiBold, Poppins_700Bold, Poppins_800ExtraBold };

function App() {
  const { c } = useTheme();
  const { t } = useTranslation();
  const signedIn = useAuth((s) => s.status === 'signedIn');
  const toastBottom = useToastBottom();

  useEffect(() => {
    void useAuth.getState().hydrate();
    void SplashScreen.hideAsync().catch(() => {});
  }, []);
  useAuthGate();
  useSocketLifecycle();
  useDeviceRegistration();

  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'slide_from_right' }}>
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        <Stack.Screen name="(onboarding)" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="filters" options={{ presentation: 'transparentModal', animation: 'slide_from_bottom', contentStyle: { backgroundColor: 'transparent' } }} />
        <Stack.Screen name="plus" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="topic/new" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="club/new" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="call/connecting" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="call/[id]" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="call/rate" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="restricted" options={{ animation: 'fade', gestureEnabled: false }} />
      </Stack>

      {/* Global overlays, mounted once. Order = stacking order. */}
      {signedIn ? (
        <>
          <MiniCallBar />
          <MiniRoomBar />
          <OutgoingRequestBar />
          <IncomingRequestsTray />
          <TalkRequestSheet />
          <GiftPickerSheet />
          <ReportSheet />
          <BlockDialog />
        </>
      ) : null}
      <OfflineBanner label={t('common:offline')} />
      <ToastHost bottomOffset={toastBottom} />
    </>
  );
}

export default function RootLayout() {
  // The splash screen stays up until the fonts are in. If they fail, go on with the system font.
  const [fontsLoaded, fontsFailed] = useFonts(FONTS);
  if (!fontsLoaded && !fontsFailed) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <App />
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

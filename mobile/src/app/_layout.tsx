import '@/i18n';

import { QueryClientProvider } from '@tanstack/react-query';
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
import { VoiceHost } from '@/voice';

installCrashReporter();
void SplashScreen.preventAutoHideAsync().catch(() => {});

function App() {
  const { c } = useTheme();
  const { t } = useTranslation();
  const signedIn = useAuth((s) => s.status === 'signedIn');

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

      {/* Expo Go's call WebView: above the screens to draw video, below every overlay. */}
      <VoiceHost />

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
      <ToastHost />
    </>
  );
}

export default function RootLayout() {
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

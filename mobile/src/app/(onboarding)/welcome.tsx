// O2 Welcome. Spec: docs/screens/O2.md. Design: design/screens/light/O2-*.svg
// Three swipeable panels explain the promise, then the sign-in buttons. Phone and email continue
// on O3; Google and Apple exchange an ID token at POST /auth/oauth.
// This is the one screen that sits on a photo: everything over it is a frosted panel (Glass.tsx),
// and the scrim in <PhotoBackdrop> is what keeps the white text readable.
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AdultsOnly, isUnderage } from '@/features/onboarding/AdultsOnly';
import { Glass, GlassScope, PhotoBackdrop, type BackdropPhoto } from '@/features/onboarding/Glass';
import { LINKS } from '@/features/onboarding/links';
import { OAuthCancelled, signInWithProvider, type OAuthProvider } from '@/features/onboarding/oauth';
import { UpdateGate } from '@/features/onboarding/UpdateGate';
import { useMeta } from '@/features/onboarding/useMeta';
import i18n, { currentLanguage, LANGUAGES, setLanguage, type AppLanguage } from '@/i18n';
import { useReduceMotion } from '@/lib/a11y';
import { useOnline } from '@/lib/online';
import { useAuth } from '@/state/auth';
import { glass, night, useTheme } from '@/theme';
import { Button, Icon, Logo, Screen, Text } from '@/ui';

// One photo per panel, in panel order: they cross-fade as the panels are swiped.
const BACKGROUNDS: readonly BackdropPhoto[] = [
  { source: require('@/assets/images/login-bg.png'), aspect: 1155 / 1362 },
  // Favour the foot of this one: the lowest face would otherwise sit behind the panel text.
  { source: require('@/assets/images/login-bg-agree.png'), aspect: 941 / 1671, position: { left: '50%', top: '70%' } },
  // The faces are in the upper third.
  { source: require('@/assets/images/login-bg-leave.png'), aspect: 1024 / 1536, position: 'top' },
];

const PANELS = ['topic', 'agree', 'leave'] as const;

// How long a panel holds before the next one slides in on its own. Long enough to read two lines
// at an unhurried pace in either language, short enough that all three are seen while the sign-in
// buttons are being looked at. The first touch stops it for good: once you are steering, we stop.
const AUTO_ADVANCE = 5000;

export default function O2Welcome() {
  const { c } = useTheme();
  const { t } = useTranslation('onboarding');
  const online = useOnline();
  const [index, setIndex] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { width } = size;
  const insets = useSafeAreaInsets();
  // Height of the sign-in card: the photos end where it starts.
  const [cardHeight, setCardHeight] = useState<number>();
  const [busy, setBusy] = useState<OAuthProvider | null>(null);
  const [failed, setFailed] = useState(false);
  const [adultsOnly, setAdultsOnly] = useState(false);
  // The server says which sign-in methods work (GET /meta). Until it answers, phone codes stay
  // hidden: they need an SMS provider, which is not set up yet.
  const methods = useMeta().data?.signIn ?? { phone: false, email: true, google: true, apple: true };
  const offered = [
    methods.phone ? ('phone' as const) : null,
    methods.google ? ('google' as const) : null,
    methods.apple && Platform.OS === 'ios' ? ('apple' as const) : null,
    methods.email ? ('email' as const) : null,
  ].filter((m) => m !== null);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [steering, setSteering] = useState(false);
  const reduceMotion = useReduceMotion();
  const [lang, setLang] = useState<AppLanguage>(currentLanguage);
  // The saved language loads a moment after launch: keep the switch in step with it.
  useEffect(() => {
    const onChange = () => setLang(currentLanguage());
    i18n.on('languageChanged', onChange);
    return () => i18n.off('languageChanged', onChange);
  }, []);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    const next = Math.round(e.nativeEvent.contentOffset.x / width);
    if (next !== index && next >= 0 && next < PANELS.length) setIndex(next);
  };
  const goTo = (i: number) => {
    setIndex(i);
    scroller.current?.scrollTo({ x: i * width, animated: true });
  };
  // The panels cycle on their own until the first swipe or dot tap, and never when the system asks
  // for less motion: an animation that repeats without being asked for is exactly what that setting
  // means to switch off.
  useEffect(() => {
    if (steering || reduceMotion || !width) return;
    const id = setTimeout(() => {
      const next = (index + 1) % PANELS.length;
      // onScroll moves `index` at the halfway point. Setting it here too makes the dots and photo flicker.
      scroller.current?.scrollTo({ x: next * width, animated: true });
    }, AUTO_ADVANCE);
    return () => clearTimeout(id);
  }, [index, steering, reduceMotion, width]);

  const oauth = async (provider: OAuthProvider) => {
    if (busy) return;
    setFailed(false);
    setBusy(provider);
    try {
      const result = await signInWithProvider(provider);
      // Saves the session and loads /bootstrap. The auth gate then opens O4 (new) or H1 (existing).
      await useAuth.getState().signIn(result);
    } catch (e) {
      if (isUnderage(e)) setAdultsOnly(true);
      else if (!(e instanceof OAuthCancelled)) setFailed(true);
    } finally {
      setBusy(null);
    }
  };
  const openCode = (channel: 'phone' | 'email') => {
    setFailed(false);
    router.push({ pathname: '/(onboarding)/code', params: { channel } });
  };
  const openLink = (url: string) => void WebBrowser.openBrowserAsync(url).catch(() => {});

  if (adultsOnly) return <AdultsOnly />;

  return (
    <GlassScope>
      <Screen bg="night" backdrop={<PhotoBackdrop photos={BACKGROUNDS} index={index} bottom={cardHeight === undefined ? undefined : cardHeight + insets.bottom} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 56, gap: 8 }}>
          <Logo size={30} />
          <Text variant="title" size={20} style={{ flex: 1, color: night.ink }} accessibilityRole="header">
            ShyPy
          </Text>
          <Glass radius={18} edge={false} accessibilityRole="radiogroup" accessibilityLabel={t('welcome.language')} style={{ flexDirection: 'row', padding: 3 }}>
            {LANGUAGES.map((l) => {
              const on = l.code === lang;
              return (
                <Pressable
                  key={l.code}
                  onPress={() => {
                    setLang(l.code);
                    setLanguage(l.code);
                  }}
                  hitSlop={{ top: 8, bottom: 8 }}
                  accessibilityRole="radio"
                  accessibilityLabel={l.label}
                  accessibilityState={{ selected: on }}
                  style={{ minHeight: 30, paddingHorizontal: 12, borderRadius: 15, justifyContent: 'center', backgroundColor: on ? glass.fillStrong : 'transparent' }}>
                  <Text variant="label" weight={on ? 'bold' : 'medium'} style={{ color: on ? night.ink : night.ink2 }}>
                    {l.label}
                  </Text>
                </Pressable>
              );
            })}
          </Glass>
        </View>

        <View style={{ flex: 1 }}>
          <ScrollView ref={scroller} onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScrollBeginDrag={() => setSteering(true)} onScroll={onScroll} scrollEventThrottle={32} style={{ flex: 1 }}>
            {PANELS.map((p, i) => (
              <View
                key={p}
                style={{ width: width || undefined, minHeight: size.height || undefined, paddingHorizontal: 28, justifyContent: 'flex-end', paddingBottom: 8 }}
                accessible
                accessibilityLabel={`${t(`welcome.panels.${p}.title`)}. ${t(`welcome.panels.${p}.body`)}`}
                accessibilityHint={t('welcome.panelHint', { n: i + 1, total: PANELS.length })}>
                <View style={{ gap: 4 }}>
                  {/* Title one step down from display and the body a step down from it: the photo
                      is the hero here, and three short lines of promise read fine at this size. */}
                  <Text variant="title" style={{ color: night.ink }}>
                    {t(`welcome.panels.${p}.title`)}
                  </Text>
                  <Text variant="label" style={{ color: night.ink2 }}>
                    {t(`welcome.panels.${p}.body`)}
                  </Text>
                </View>
              </View>
            ))}
          </ScrollView>
          <View style={{ flexDirection: 'row', gap: 4, paddingHorizontal: 22, paddingVertical: 4 }}>
            {PANELS.map((p, i) => (
              <Pressable
                key={p}
                onPress={() => {
                  setSteering(true);
                  goTo(i);
                }}
                hitSlop={{ top: 16, bottom: 16 }}
                accessibilityRole="button"
                accessibilityLabel={t('welcome.panelDot', { n: i + 1, title: t(`welcome.panels.${p}.title`) })}
                accessibilityState={{ selected: i === index }}
                style={{ paddingHorizontal: 4, paddingVertical: 6 }}>
                <View style={{ width: i === index ? 22 : 8, height: 8, borderRadius: 4, backgroundColor: i === index ? c.primary : glass.line }} />
              </Pressable>
            ))}
          </View>
        </View>

        <View onLayout={(e) => setCardHeight(e.nativeEvent.layout.height)} style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
          <Glass strong radius={32} padding={16} style={{ gap: 10 }}>
            {failed ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 14, backgroundColor: c.dangerSoft }} accessibilityRole="alert" accessibilityLiveRegion="polite">
                <Icon name="warn" size={18} color={c.dangerInk} />
                <Text variant="label" color="dangerInk" style={{ flex: 1 }}>
                  {t('welcome.failed')}
                </Text>
              </View>
            ) : null}
            {/* The server says which methods work (GET /meta); the first on offer is the one
                primary button, the rest stay quiet glass/ghost. */}
            {offered.map((method, i) => {
              const primary = i === 0;
              if (method === 'phone' || method === 'email')
                return (
                  <Button
                    key={method}
                    kind={primary ? undefined : 'ghost'}
                    height={primary ? undefined : 44}
                    full={primary ? undefined : true}
                    label={t(`welcome.${method}`)}
                    icon={method === 'phone' ? 'phone' : 'mail'}
                    onPress={() => openCode(method)}
                    disabled={!!busy}
                  />
                );
              return (
                <Button
                  key={method}
                  kind={primary ? undefined : 'glass'}
                  height={primary ? undefined : 48}
                  label={t(`welcome.${method}`)}
                  icon={method}
                  loading={busy === method}
                  disabled={!online || (!!busy && busy !== method)}
                  onPress={() => void oauth(method)}
                />
              );
            })}
            {offered.length === 0 ? (
              <Text variant="label" align="center" style={{ color: night.ink2 }}>
                {t('welcome.noMethods')}
              </Text>
            ) : null}
            <Text variant="caption" align="center" style={{ color: night.ink2 }}>
              {t('welcome.legalPrefix')}
              <Text variant="caption" weight="bold" color="primaryText" accessibilityRole="link" onPress={() => openLink(LINKS.terms)}>
                {t('welcome.terms')}
              </Text>
              {t('welcome.legalAnd')}
              <Text variant="caption" weight="bold" color="primaryText" accessibilityRole="link" onPress={() => openLink(LINKS.privacy)}>
                {t('welcome.privacy')}
              </Text>
              {t('welcome.legalSuffix')}
              {'\n'}
              {t('welcome.adults')}
            </Text>
          </Glass>
        </View>
        <UpdateGate />
      </Screen>
    </GlassScope>
  );
}

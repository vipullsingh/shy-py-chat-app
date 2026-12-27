// O2 Welcome. Spec: docs/screens/O2.md. Design: design/screens/light/O2-*.svg
// Three swipeable panels explain the promise, then the sign-in buttons. Phone and email continue
// on O3; Google and Apple exchange an ID token at POST /auth/oauth.
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { AdultsOnly, isUnderage } from '@/features/onboarding/AdultsOnly';
import { LINKS } from '@/features/onboarding/links';
import { OAuthCancelled, signInWithProvider, type OAuthProvider } from '@/features/onboarding/oauth';
import { UpdateGate } from '@/features/onboarding/UpdateGate';
import { useMeta } from '@/features/onboarding/useMeta';
import i18n, { currentLanguage, LANGUAGES, setLanguage, type AppLanguage } from '@/i18n';
import { useOnline } from '@/lib/online';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme';
import { Avatar, Button, Card, Icon, Logo, Screen, Tag, Text } from '@/ui';

const PANELS = ['topic', 'agree', 'leave'] as const;
type Panel = (typeof PANELS)[number];

/** Small scene above each panel's text, built from the same pieces the app uses. */
function PanelArt({ panel }: { panel: Panel }) {
  const { c } = useTheme();
  const { t } = useTranslation('onboarding');
  if (panel === 'topic')
    return (
      <View style={{ alignSelf: 'stretch', gap: 10 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Card padding={14} style={{ transform: [{ rotate: '-2deg' }] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar name={t('welcome.art.author')} size={36} online />
            <View style={{ flex: 1 }}>
              <Text weight="bold">{t('welcome.art.author')}</Text>
              <Text variant="caption" color="ink2">
                {t('welcome.art.meta')}
              </Text>
            </View>
          </View>
          <Text style={{ marginTop: 10 }}>{t('welcome.art.topic')}</Text>
        </Card>
        <View style={{ alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 38, borderRadius: 19, backgroundColor: c.primarySoft, transform: [{ rotate: '2deg' }] }}>
          <Icon name="mic" size={18} color={c.primaryText} />
          <Text variant="label" color="primaryText">
            {t('welcome.art.wants')}
          </Text>
        </View>
      </View>
    );
  if (panel === 'agree')
    return (
      <View style={{ alignItems: 'center', gap: 14 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Avatar name={t('welcome.art.author')} size={76} ring />
          <View style={{ width: 44, height: 44, borderRadius: 22, marginHorizontal: -8, zIndex: 1, backgroundColor: c.good, borderWidth: 3, borderColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" size={22} color={c.bg} strokeWidth={3} />
          </View>
          <Avatar name={t('welcome.art.other')} size={76} ring />
        </View>
        <Tag label={t('welcome.art.bothYes')} tone="good" icon="check" style={{ alignSelf: 'center', transform: [{ rotate: '-2deg' }] }} />
      </View>
    );
  return (
    <View style={{ alignItems: 'center', gap: 14 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, paddingRight: 14, borderRadius: 36, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line }}>
        <Avatar name={t('welcome.art.other')} size={44} />
        <View style={{ marginRight: 8 }}>
          <Text weight="bold">{t('welcome.art.other')}</Text>
          <Text variant="caption" color="ink2">
            {t('welcome.art.timer')}
          </Text>
        </View>
        <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="phoneend" size={24} color={c.bg} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name="shield" size={16} color={c.ink2} />
        <Text variant="caption" color="ink2">
          {t('welcome.art.leave')}
        </Text>
      </View>
    </View>
  );
}

export default function O2Welcome() {
  const { c } = useTheme();
  const { t } = useTranslation('onboarding');
  const online = useOnline();
  const [index, setIndex] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { width } = size;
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
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, minHeight: 56, gap: 8 }}>
        <Logo size={30} />
        <Text variant="title" size={20} style={{ flex: 1 }} accessibilityRole="header">
          ShyPy
        </Text>
        <View accessibilityRole="radiogroup" accessibilityLabel={t('welcome.language')} style={{ flexDirection: 'row', borderRadius: 18, backgroundColor: c.surface2, padding: 3 }}>
          {LANGUAGES.map((l) => {
            const on = l.code === lang;
            return (
              <Pressable key={l.code} onPress={() => { setLang(l.code); setLanguage(l.code); }} hitSlop={{ top: 8, bottom: 8 }} accessibilityRole="radio" accessibilityLabel={l.label} accessibilityState={{ selected: on }} style={{ minHeight: 30, paddingHorizontal: 12, borderRadius: 15, justifyContent: 'center', backgroundColor: on ? c.surface : 'transparent' }}>
                <Text variant="label" weight={on ? 'bold' : 'medium'} color={on ? 'primaryText' : 'ink2'}>
                  {l.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ flex: 1 }}>
        <ScrollView ref={scroller} onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={32} style={{ flex: 1 }}>
          {PANELS.map((p, i) => (
            <View key={p} style={{ width: width || undefined, minHeight: size.height || undefined, paddingHorizontal: 28, justifyContent: 'center', gap: 22 }} accessible accessibilityLabel={`${t(`welcome.panels.${p}.title`)}. ${t(`welcome.panels.${p}.body`)}`} accessibilityHint={t('welcome.panelHint', { n: i + 1, total: PANELS.length })}>
              <View style={{ minHeight: 150, alignItems: 'center', justifyContent: 'center' }}>
                <PanelArt panel={p} />
              </View>
              <View style={{ gap: 6 }}>
                <Text variant="display">{t(`welcome.panels.${p}.title`)}</Text>
                <Text color="ink2">{t(`welcome.panels.${p}.body`)}</Text>
              </View>
            </View>
          ))}
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: 4, paddingHorizontal: 22, paddingVertical: 4 }}>
          {PANELS.map((p, i) => (
            <Pressable key={p} onPress={() => goTo(i)} hitSlop={{ top: 16, bottom: 16 }} accessibilityRole="button" accessibilityLabel={t('welcome.panelDot', { n: i + 1, title: t(`welcome.panels.${p}.title`) })} accessibilityState={{ selected: i === index }} style={{ paddingHorizontal: 4, paddingVertical: 6 }}>
              <View style={{ width: i === index ? 22 : 8, height: 8, borderRadius: 4, backgroundColor: i === index ? c.primary : c.ink3 }} />
            </Pressable>
          ))}
        </View>
      </View>

      <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, gap: 10 }}>
        {failed ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 14, backgroundColor: c.dangerSoft }} accessibilityRole="alert" accessibilityLiveRegion="polite">
            <Icon name="warn" size={18} color={c.dangerInk} />
            <Text variant="label" color="dangerInk" style={{ flex: 1 }}>
              {t('welcome.failed')}
            </Text>
          </View>
        ) : null}
        {offered.map((method, i) => {
          // One primary button: the first method on offer. The rest are quieter.
          const kind = i === 0 ? 'primary' : method === 'email' ? 'ghost' : 'outline';
          const height = i === 0 ? undefined : method === 'email' ? 44 : 48;
          if (method === 'phone' || method === 'email')
            return <Button key={method} kind={kind} height={height} full={kind === 'ghost' ? true : undefined} label={t(`welcome.${method}`)} icon={method === 'phone' ? 'phone' : 'mail'} onPress={() => openCode(method)} disabled={!!busy} />;
          return <Button key={method} kind={kind} height={height} label={t(`welcome.${method}`)} icon={method === 'google' ? 'globe' : 'user'} loading={busy === method} disabled={!online || (!!busy && busy !== method)} onPress={() => void oauth(method)} />;
        })}
        {offered.length === 0 ? (
          <Text variant="label" color="ink2" align="center">
            {t('welcome.noMethods')}
          </Text>
        ) : null}
        <Text variant="caption" color="ink2" align="center">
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
      </View>
      <UpdateGate />
    </Screen>
  );
}

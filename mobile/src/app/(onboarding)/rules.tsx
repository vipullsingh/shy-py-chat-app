// O5 Community rules. Spec: docs/screens/O5.md. Design: design/screens/light/O5-*.svg
// Two parts on purpose: first the five rules, then the privacy notice with its own consent.
// The accepted rules version and the time are stored by POST /onboarding/rules.
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { ApiError } from '@/api/client';
import { onboardingApi } from '@/api/onboarding';
import { advance, recoverStep, STEP_NUMBER } from '@/features/onboarding/flow';
import { LINKS } from '@/features/onboarding/links';
import { OnboardingShell } from '@/features/onboarding/Shell';
import { useOnline } from '@/lib/online';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme';
import { Button, Checkbox, Icon, Text, type IconName } from '@/ui';

const RULES: { key: 'kind' | 'sexual' | 'hate' | 'personal' | 'recording'; icon: IconName }[] = [
  { key: 'kind', icon: 'heart' },
  { key: 'sexual', icon: 'block' },
  { key: 'hate', icon: 'shield' },
  { key: 'personal', icon: 'lock' },
  { key: 'recording', icon: 'micoff' },
];
const DATA: { key: 'account' | 'profile' | 'activity' | 'calls' | 'device'; icon: IconName }[] = [
  { key: 'account', icon: 'phone' },
  { key: 'profile', icon: 'user' },
  { key: 'activity', icon: 'chat' },
  { key: 'calls', icon: 'mic' },
  { key: 'device', icon: 'device' },
];

function Row({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 14 }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={20} color={c.primaryText} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text weight="bold">{title}</Text>
        <Text variant="label" weight="regular" color="ink2">
          {body}
        </Text>
      </View>
    </View>
  );
}

function LinkLine({ label, url }: { label: string; url: string }) {
  return (
    <Pressable onPress={() => void WebBrowser.openBrowserAsync(url).catch(() => {})} hitSlop={8} accessibilityRole="link" accessibilityLabel={label} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
      <Text weight="semibold" color="primaryText">
        {label}
      </Text>
      <Icon name="chev" size={16} color="primaryText" />
    </Pressable>
  );
}

export default function O5Rules() {
  const { c } = useTheme();
  const { t } = useTranslation('onboarding');
  const online = useOnline();
  const rulesVersion = useAuth((s) => {
    const v = (s.bootstrap as { rulesVersion?: unknown } | null)?.rulesVersion;
    return typeof v === 'string' && v ? v : '1';
  });
  const [part, setPart] = useState<'rules' | 'privacy'>('rules');
  const [agreed, setAgreed] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy || !agreed || !consent) return;
    setBusy(true);
    setError(null);
    try {
      let res;
      try {
        res = await onboardingApi.rules(rulesVersion);
      } catch (e) {
        // The rules were updated since the app loaded: fetch the current version and accept that one.
        if (!(e instanceof ApiError) || e.code !== 'validation' || e.details.rulesVersion === undefined) throw e;
        const fresh = (await useAuth.getState().refreshBootstrap()) as { rulesVersion?: unknown } | null;
        if (typeof fresh?.rulesVersion !== 'string' || fresh.rulesVersion === rulesVersion) throw e;
        res = await onboardingApi.rules(fresh.rulesVersion);
      }
      await advance(res.onboardingStep);
    } catch (e) {
      if (recoverStep(e)) return;
      setError(e instanceof ApiError && e.isNetwork ? t('common:error.network') : t('common:error.generic'));
    } finally {
      setBusy(false);
    }
  };

  if (part === 'rules')
    return (
      <OnboardingShell
        step={STEP_NUMBER.rules}
        title={t('rules.title')}
        footer={
          <View style={{ gap: 6 }}>
            <Checkbox value={agreed} onChange={setAgreed} label={t('rules.agree')} />
            <Button label={t('common:continue')} disabled={!agreed} onPress={() => setPart('privacy')} />
          </View>
        }>
        {RULES.map((r) => (
          <Row key={r.key} icon={r.icon} title={t(`rules.items.${r.key}.title`)} body={t(`rules.items.${r.key}.body`)} />
        ))}
        <LinkLine label={t('rules.guidelines')} url={LINKS.guidelines} />
      </OnboardingShell>
    );

  return (
    <OnboardingShell
      step={STEP_NUMBER.rules}
      title={t('privacy.title')}
      sub={t('privacy.sub')}
      footer={
        <View style={{ gap: 6 }}>
          {error ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="polite">
              <Icon name="warn" size={18} color={c.dangerInk} />
              <Text variant="label" color="dangerInk" style={{ flex: 1 }}>
                {error}
              </Text>
            </View>
          ) : null}
          <Checkbox value={consent} onChange={setConsent} label={t('privacy.consent')} />
          <Button label={t('privacy.accept')} loading={busy} disabled={!consent || !online} onPress={() => void submit()} />
          <Button kind="ghost" height={44} full label={t('privacy.backToRules')} onPress={() => setPart('rules')} disabled={busy} />
        </View>
      }>
      {DATA.map((d) => (
        <Row key={d.key} icon={d.icon} title={t(`privacy.items.${d.key}.title`)} body={t(`privacy.items.${d.key}.body`)} />
      ))}
      <View style={{ padding: 14, borderRadius: 16, backgroundColor: c.surface2, gap: 4 }}>
        <Text weight="bold">{t('privacy.never.title')}</Text>
        <Text variant="label" weight="regular" color="ink2">
          {t('privacy.never.body')}
        </Text>
      </View>
      <LinkLine label={t('privacy.full')} url={LINKS.privacy} />
    </OnboardingShell>
  );
}

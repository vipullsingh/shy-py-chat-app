// O3 Sign-in code. Spec: docs/screens/O3.md. Design: design/screens/light/O3-*.svg
// Step 1 asks for the phone number (+91 preselected) or the email and sends a code.
// Step 2 takes the six digits and submits by itself on the sixth.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, TextInput, View, type TextStyle } from 'react-native';

import { authApi, type OtpStart } from '@/api/auth';
import { ApiError } from '@/api/client';
import { AdultsOnly, isUnderage } from '@/features/onboarding/AdultsOnly';
import { useOnline } from '@/lib/online';
import { useAuth } from '@/state/auth';
import { border, useTheme } from '@/theme';
import { Button, Field, Icon, Screen, Text, TopBar } from '@/ui';

const CODE_LENGTH = 6;
const COUNTRY_CODE = '+91';

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
const prettyPhone = (digits: string) => `${COUNTRY_CODE} ${digits.slice(0, 5)} ${digits.slice(5)}`.trim();

export default function O3Code() {
  const { c, radius } = useTheme();
  const { t, i18n } = useTranslation('onboarding');
  const online = useOnline();
  const params = useLocalSearchParams<{ channel?: string }>();
  const channel: 'phone' | 'email' = params.channel === 'email' ? 'email' : 'phone';

  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState<OtpStart | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [adultsOnly, setAdultsOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const codeInput = useRef<ComponentRef<typeof TextInput>>(null);

  const stage = otp ? 'code' : 'id';
  const idValid = channel === 'phone' ? /^[6-9]\d{9}$/.test(phone) : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const sentTo = channel === 'phone' ? prettyPhone(phone) : email.trim();

  // One ticker drives the resend countdown and the lock after too many wrong codes.
  const ticking = resendIn > 0 || lockedUntil !== null;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => {
      setResendIn((s) => Math.max(0, s - 1));
      setLockedUntil((until) => (until !== null && until <= Date.now() ? null : until));
    }, 1000);
    return () => clearInterval(timer);
  }, [ticking]);

  const timeOf = (iso: unknown) => {
    const d = typeof iso === 'string' ? new Date(iso) : null;
    return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit' }) : null;
  };

  /** Turns a server error into the copy for this screen. Returns true when the number is locked. */
  const showError = (e: unknown) => {
    if (isUnderage(e)) return setAdultsOnly(true);
    if (!(e instanceof ApiError)) return setError(t('common:error.generic'));
    if (e.isNetwork) return setError(t('common:error.network'));
    switch (e.code) {
      case 'wrong_code': {
        const left = Number(e.details.attemptsLeft);
        return setError(Number.isFinite(left) ? t('code.wrong', { count: left }) : t('code.wrongPlain'));
      }
      case 'expired_code':
        setResendIn(0);
        return setError(t('code.expired'));
      case 'too_many_attempts': {
        const at = typeof e.details.retryAt === 'string' ? new Date(e.details.retryAt).getTime() : NaN;
        if (Number.isFinite(at)) setLockedUntil(at);
        const time = timeOf(e.details.retryAt);
        return setError(time ? t('code.locked', { time }) : t('code.lockedPlain'));
      }
      case 'resend_too_soon': {
        // Only the resend timer: show the countdown again, not a lock.
        const at = typeof e.details.retryAt === 'string' ? new Date(e.details.retryAt).getTime() : NaN;
        if (Number.isFinite(at)) setResendIn(Math.max(1, Math.ceil((at - Date.now()) / 1000)));
        return setError(t('code.resendTooSoon'));
      }
      case 'unsupported_country':
        return setError(t('code.unsupportedCountry'));
      case 'validation':
        return setError(channel === 'phone' ? t('code.invalidPhone') : t('code.invalidEmail'));
      case 'rate_limited':
        return setError(t('common:error.rateLimited'));
      default:
        return setError(t('code.sendFailed'));
    }
  };

  const send = async () => {
    if (busy || !idValid) return;
    setBusy(true);
    setError(null);
    try {
      const res = await authApi.otpStart(channel === 'phone' ? { channel, phone: `${COUNTRY_CODE}${phone}` } : { channel, email: email.trim().toLowerCase() });
      setOtp(res);
      setCode('');
      setResendIn(res.resendAfter ?? 30);
      setLockedUntil(null);
      setTimeout(() => codeInput.current?.focus(), 250);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value: string) => {
    if (!otp || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await authApi.otpVerify(otp.requestId, value);
      // Saves the session and loads /bootstrap. The auth gate then opens O4 (new) or H1 (existing).
      await useAuth.getState().signIn(result);
    } catch (e) {
      setCode('');
      showError(e);
      setTimeout(() => codeInput.current?.focus(), 100);
    } finally {
      setBusy(false);
    }
  };

  const onCode = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    if (error) setError(null);
    if (digits.length === CODE_LENGTH) void verify(digits);
  };

  const changeId = () => {
    setOtp(null);
    setCode('');
    setError(null);
    setLockedUntil(null);
  };

  const locked = lockedUntil !== null;
  const errorLine = error ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Icon name="warn" size={18} color={c.dangerInk} />
      <Text variant="label" color="dangerInk" style={{ flex: 1 }}>
        {error}
      </Text>
    </View>
  ) : null;

  if (adultsOnly) return <AdultsOnly />;

  return (
    <Screen
      scroll
      padded
      header={<TopBar back onBack={stage === 'code' ? changeId : undefined} />}
      footer={stage === 'id' ? <Button label={t('code.send')} onPress={() => void send()} loading={busy} disabled={!idValid || !online} /> : undefined}
      contentStyle={{ paddingTop: 8, gap: 18 }}>
      {stage === 'id' ? (
        <>
          <View style={{ gap: 6 }}>
            <Text variant="display" accessibilityRole="header">
              {channel === 'phone' ? t('code.phoneTitle') : t('code.emailTitle')}
            </Text>
            <Text color="ink2">{t('code.idSub')}</Text>
          </View>
          {channel === 'phone' ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View accessible accessibilityLabel={t('code.countryCode', { code: COUNTRY_CODE })} style={{ minHeight: 52, paddingHorizontal: 14, borderRadius: radius.field, backgroundColor: c.surface2, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon name="globe" size={18} color={c.ink2} />
                <Text weight="bold">{COUNTRY_CODE}</Text>
              </View>
              <Field
                style={{ flex: 1 }}
                placeholder={t('code.phonePlaceholder')}
                accessibilityLabel={t('code.phoneLabel')}
                value={phone}
                onChangeText={(v) => {
                  setPhone(v.replace(/\D/g, '').slice(-10));
                  setError(null);
                }}
                keyboardType="number-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                autoFocus
                maxLength={14}
                returnKeyType="done"
                onSubmitEditing={() => void send()}
              />
            </View>
          ) : (
            <Field
              icon="mail"
              placeholder={t('code.emailPlaceholder')}
              accessibilityLabel={t('code.emailLabel')}
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                setError(null);
              }}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              autoFocus
              maxLength={254}
              returnKeyType="done"
              onSubmitEditing={() => void send()}
            />
          )}
          {errorLine}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="lock" size={16} color={c.ink3} />
            <Text variant="caption" color="ink2" style={{ flex: 1 }}>
              {channel === 'phone' ? t('code.privatePhone') : t('code.privateEmail')}
            </Text>
          </View>
          <Button
            kind="ghost"
            height={44}
            full={false}
            label={channel === 'phone' ? t('code.useEmail') : t('code.usePhone')}
            onPress={() => {
              setError(null);
              router.setParams({ channel: channel === 'phone' ? 'email' : 'phone' });
            }}
            style={{ alignSelf: 'center' }}
          />
        </>
      ) : (
        <>
          <View style={{ gap: 6 }}>
            <Text variant="display" accessibilityRole="header">
              {t('code.title')}
            </Text>
            <Text color="ink2">{t('code.sentTo', { to: sentTo })}</Text>
            <Pressable onPress={changeId} hitSlop={12} accessibilityRole="button" accessibilityLabel={channel === 'phone' ? t('code.changeNumber') : t('code.changeEmail')} style={{ alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' }}>
              <Text weight="semibold" color="primaryText">
                {channel === 'phone' ? t('code.changeNumber') : t('code.changeEmail')}
              </Text>
            </Pressable>
          </View>

          <View>
            <View style={{ flexDirection: 'row', gap: 8 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {Array.from({ length: CODE_LENGTH }, (_, i) => {
                const active = focused && !locked && i === Math.min(code.length, CODE_LENGTH - 1);
                return (
                  <View key={i} style={{ flex: 1, maxWidth: 56, height: 60, borderRadius: radius.field, backgroundColor: c.surface, borderWidth: active || error ? border.control : border.hairline, borderColor: error ? c.danger : active ? c.primary : c.line, alignItems: 'center', justifyContent: 'center', opacity: locked ? 0.5 : 1 }}>
                    <Text variant="title" size={24} maxFontSizeMultiplier={1.3}>
                      {code[i] ?? ''}
                    </Text>
                  </View>
                );
              })}
            </View>
            {/* One real input lies over the boxes, so paste, SMS autofill and screen readers all work. */}
            <TextInput
              ref={codeInput}
              value={code}
              onChangeText={onCode}
              editable={!locked && !busy}
              keyboardType="number-pad"
              autoComplete="sms-otp"
              textContentType="oneTimeCode"
              maxLength={CODE_LENGTH}
              autoFocus
              caretHidden
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              accessibilityLabel={t('code.inputLabel')}
              style={[{ position: 'absolute', inset: 0, opacity: 0.02, color: 'transparent', fontSize: 1 }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : null]}
            />
          </View>

          {errorLine}
          {busy ? (
            <Text variant="label" color="ink2" accessibilityLiveRegion="polite">
              {t('code.checking')}
            </Text>
          ) : null}
          {otp?.devCode ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 14, backgroundColor: c.accentSoft }}>
              <Icon name="info" size={18} color={c.accentInk} />
              <Text variant="label" color="accentInk" style={{ flex: 1 }}>
                {t('code.devHint', { code: otp.devCode })}
              </Text>
            </View>
          ) : null}

          {resendIn > 0 ? (
            <Text color="ink2" accessibilityLiveRegion="none">
              {t('code.resendIn', { time: clock(resendIn) })}
            </Text>
          ) : (
            <Button kind="soft" height={44} full={false} label={t('code.resend')} onPress={() => void send()} disabled={busy || locked || !online} />
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="lock" size={16} color={c.ink3} />
            <Text variant="caption" color="ink2" style={{ flex: 1 }}>
              {channel === 'phone' ? t('code.privatePhone') : t('code.privateEmail')}
            </Text>
          </View>
        </>
      )}
    </Screen>
  );
}

// P9 Delete account: what is removed → optional reason → store-subscription warning → sign in again → confirm.
// Deletion is scheduled, not immediate: it can be cancelled for 14 days from the Account screen.
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { authApi, type OtpStart } from '@/api/auth';
import { API_BASE, ApiError } from '@/api/client';
import { settingsApi, type SignInMethod } from '@/api/settings';
import { OAuthCancelled, signInWithProvider, type OAuthProvider } from '@/features/onboarding/oauth';
import { useOnline } from '@/lib/online';
import { useAuth, useLimit } from '@/state/auth';
import { queryClient } from '@/state/query';
import { useTheme } from '@/theme';
import { Button, Card, Field, Icon, Radio, Sheet, Text } from '@/ui';

import { explain, fmtDate, qk } from './shared';

type Step = 'what' | 'reason' | 'store' | 'signin' | 'confirm' | 'done';
const REASONS = ['break', 'notUseful', 'safety', 'privacy', 'other'] as const;
const REMOVED = ['profile', 'topics', 'chats', 'faves', 'coins'] as const;

const normalisePhone = (raw: string) => {
  const digits = raw.replace(/\D/g, '');
  return raw.trim().startsWith('+') ? `+${digits}` : `+91${digits.slice(-10)}`;
};

export function DeleteAccountFlow({ visible, onClose, methods, myId, nickname, hasPlus }: { visible: boolean; onClose: () => void; methods: SignInMethod[]; myId: string; nickname: string; hasPlus: boolean }) {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const online = useOnline();
  const days = useLimit('accountDeleteDays', 14);

  const otpMethod = methods.find((m) => m.kind === 'phone') ?? methods.find((m) => m.kind === 'email') ?? null;
  // An account with no phone or email signs in again with its provider. The server only accepts a fresh sign-in.
  const provider: OAuthProvider = methods.some((m) => m.kind === 'google') ? 'google' : 'apple';
  const [step, setStep] = useState<Step>('what');
  const [reason, setReason] = useState<string | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [identity, setIdentity] = useState('');
  const [otp, setOtp] = useState<OtpStart | null>(null);
  const [code, setCode] = useState('');
  const [verified, setVerified] = useState(false);
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);

  const reset = () => {
    setStep('what');
    setReason(null);
    setReasonText('');
    setIdentity('');
    setOtp(null);
    setCode('');
    setVerified(false);
  };
  const close = () => {
    onClose();
    if (step === 'done') void queryClient.invalidateQueries({ queryKey: qk.account });
    reset();
  };

  const sendCode = useMutation({
    mutationFn: () => (otpMethod?.kind === 'phone' ? authApi.otpStart({ channel: 'phone', phone: normalisePhone(identity) }) : authApi.otpStart({ channel: 'email', email: identity.trim().toLowerCase() })),
    onSuccess: (res) => {
      setOtp(res);
      setCode('');
    },
  });

  /** Adopts a fresh session, after checking that the sign-in belongs to THIS account. */
  const adopt = async (tokens: { accessToken: string; refreshToken: string }) => {
    const res = await fetch(`${API_BASE}/me`, { headers: { Authorization: `Bearer ${tokens.accessToken}`, Accept: 'application/json' } });
    const who = res.ok ? ((await res.json()) as { id?: string }) : null;
    if (who?.id !== myId) {
      void fetch(`${API_BASE}/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${tokens.accessToken}` } }).catch(() => {});
      throw new ApiError(403, 'other_account', t('delete.otherAccount'));
    }
    await useAuth.getState().signIn({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
  };
  const signedIn = () => {
    setVerified(true);
    setStep('confirm');
  };

  const verify = useMutation({
    mutationFn: async () => adopt(await authApi.otpVerify(otp?.requestId ?? '', code.trim())),
    onSuccess: signedIn,
  });

  const viaProvider = useMutation({
    mutationFn: async () => {
      try {
        await adopt(await signInWithProvider(provider));
        return true;
      } catch (e) {
        if (e instanceof OAuthCancelled) return false; // closing the provider's window is not an error
        throw e;
      }
    },
    onSuccess: (ok) => {
      if (ok) signedIn();
    },
  });

  const remove = useMutation({
    mutationFn: () => settingsApi.deleteAccount([reason ? t(`delete.reasons.${reason}`, { lng: 'en' }) : '', reasonText.trim()].filter(Boolean).join(': ') || undefined),
    onSuccess: (res) => {
      setScheduledFor(res?.scheduledFor ?? null);
      setStep('done');
    },
    onError: (e) => {
      // The fresh sign-in is only good for a few minutes: ask again instead of showing a dead end.
      if (e instanceof ApiError && e.code === 'reauth_required') {
        setVerified(false);
        setOtp(null);
        setCode('');
        setStep('signin');
      }
    },
  });

  const errorText = (e: unknown) => {
    if (e instanceof ApiError) {
      if (e.code === 'wrong_code') return t('delete.wrongCode');
      if (e.code === 'expired_code') return t('delete.expiredCode');
      if (e.code === 'too_many_attempts') return t('delete.tooMany');
    }
    return explain(e);
  };

  const titles: Record<Step, string> = { what: t('delete.whatTitle'), reason: t('delete.reasonTitle'), store: t('delete.storeTitle'), signin: t('delete.signinTitle'), confirm: t('delete.confirmTitle'), done: t('delete.doneTitle') };

  const footer =
    step === 'what' ? (
      <Button label={t('common:continue')} kind="outline" onPress={() => setStep('reason')} />
    ) : step === 'reason' ? (
      <Button label={reason || reasonText.trim() ? t('common:continue') : t('common:skip')} kind="outline" onPress={() => setStep('store')} />
    ) : step === 'store' ? (
      <Button label={t('delete.storeUnderstood')} kind="outline" onPress={() => setStep(verified ? 'confirm' : 'signin')} />
    ) : step === 'signin' ? (
      !otpMethod ? (
        <Button label={t(provider === 'google' ? 'delete.signinGoogle' : 'delete.signinApple')} kind="outline" loading={viaProvider.isPending} disabled={!online} onPress={() => viaProvider.mutate()} />
      ) : otp ? (
        <Button label={t('delete.verify')} kind="outline" loading={verify.isPending} disabled={code.trim().length < 4 || !online} onPress={() => verify.mutate()} />
      ) : (
        <Button label={t('delete.sendCode')} kind="outline" loading={sendCode.isPending} disabled={identity.trim().length < 5 || !online} onPress={() => sendCode.mutate()} />
      )
    ) : step === 'confirm' ? (
      <View style={{ gap: 8 }}>
        <Button label={t('delete.confirm')} kind="danger" icon="trash" loading={remove.isPending} disabled={!online} onPress={() => remove.mutate()} />
        <Button label={t('delete.keep')} kind="outline" disabled={remove.isPending} onPress={close} />
      </View>
    ) : (
      <Button label={t('common:done')} kind="outline" onPress={close} />
    );

  return (
    <Sheet visible={visible} onClose={remove.isPending ? () => {} : close} title={titles[step]} footer={footer} dismissable={false}>
      <View style={{ gap: 12, paddingBottom: 8 }}>
        {step === 'what' ? (
          <>
            <Text color="ink2">{t('delete.whatBody', { days })}</Text>
            {REMOVED.map((key) => (
              <View key={key} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                <Icon name="trash" size={18} color={c.dangerInk} />
                <Text style={{ flex: 1 }}>{t(`delete.removed.${key}`)}</Text>
              </View>
            ))}
            <Card tone="muted">
              <Text variant="caption" color="ink2">
                {t('delete.kept')}
              </Text>
            </Card>
          </>
        ) : null}

        {step === 'reason' ? (
          <>
            <Text color="ink2">{t('delete.reasonBody')}</Text>
            <View accessibilityRole="radiogroup">
              {REASONS.map((key) => (
                <Radio key={key} label={t(`delete.reasons.${key}`)} value={reason === key} onChange={() => setReason(key)} />
              ))}
            </View>
            <Field placeholder={t('delete.reasonHint')} value={reasonText} onChangeText={setReasonText} multiline maxLength={300} counter height={80} />
          </>
        ) : null}

        {step === 'store' ? (
          <Card tone={hasPlus ? 'accent' : 'muted'} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
            <Icon name="warn" size={22} color={hasPlus ? c.accentInk : c.ink2} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text weight="bold">{hasPlus ? t('delete.storeActive') : t('delete.storeNone')}</Text>
              <Text variant="caption" color="ink2">
                {t('delete.storeBody')}
              </Text>
            </View>
          </Card>
        ) : null}

        {step === 'signin' ? (
          otpMethod ? (
            <>
              <Text color="ink2">{t(otpMethod.kind === 'phone' ? 'delete.signinPhone' : 'delete.signinEmail', { hint: otpMethod.label })}</Text>
              <Field
                label={otpMethod.kind === 'phone' ? t('delete.phone') : t('delete.email')}
                value={identity}
                onChangeText={(v) => {
                  setIdentity(v);
                  if (otp) setOtp(null);
                }}
                keyboardType={otpMethod.kind === 'phone' ? 'phone-pad' : 'email-address'}
                autoCapitalize="none"
                autoCorrect={false}
                icon={otpMethod.kind === 'phone' ? 'phone' : 'mail'}
                error={sendCode.isError ? errorText(sendCode.error) : null}
              />
              {otp ? (
                <>
                  <Field label={t('delete.code')} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} autoFocus error={verify.isError ? errorText(verify.error) : null} help={otp.devCode ? t('delete.devCode', { code: otp.devCode }) : t('delete.codeSent')} />
                  <Button label={t('delete.resend')} kind="ghost" height={36} disabled={sendCode.isPending || !online} onPress={() => sendCode.mutate()} />
                </>
              ) : null}
            </>
          ) : (
            <>
              <Text color="ink2">{t('delete.signinProvider')}</Text>
              {viaProvider.isError ? (
                <Text variant="caption" color="dangerInk" accessibilityLiveRegion="polite">
                  {errorText(viaProvider.error)}
                </Text>
              ) : null}
            </>
          )
        ) : null}

        {step === 'confirm' ? (
          <>
            <Text color="ink2">{t('delete.confirmBody', { days })}</Text>
            {remove.isError ? (
              <Text variant="caption" color="dangerInk" accessibilityLiveRegion="polite">
                {explain(remove.error)}
              </Text>
            ) : null}
          </>
        ) : null}

        {step === 'done' ? (
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }} accessibilityLiveRegion="polite">
            <Icon name="calendar" size={24} color={c.ink2} />
            <Text style={{ flex: 1 }}>{scheduledFor ? t('delete.doneBody', { date: fmtDate(scheduledFor), days }) : t('delete.doneBodyNoDate', { days })}</Text>
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

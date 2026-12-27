// P9 Sign-in methods: add a phone or email (proved with a code sent to it), or remove a method.
// The server only allows this from a session signed in within the last few minutes, so the sheet
// asks the person to sign in again when the server says so, then carries on.
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { authApi, type OtpStart } from '@/api/auth';
import { API_BASE, ApiError } from '@/api/client';
import { settingsApi, type Account, type SignInMethod } from '@/api/settings';
import { OAuthCancelled, signInWithProvider, type OAuthProvider } from '@/features/onboarding/oauth';
import { useOnline } from '@/lib/online';
import { useAuth } from '@/state/auth';
import { queryClient } from '@/state/query';
import { toast } from '@/state/ui';
import { Button, Field, Sheet, Text } from '@/ui';

import { explain, qk } from './shared';

export type MethodChange = { action: 'add'; kind: 'phone' | 'email' } | { action: 'remove'; method: SignInMethod };
type Step = 'start' | 'code' | 'signin';

const normalisePhone = (raw: string) => {
  const digits = raw.replace(/\D/g, '');
  return raw.trim().startsWith('+') ? `+${digits}` : `+91${digits.slice(-10)}`;
};
const startCode = (kind: 'phone' | 'email', value: string) =>
  kind === 'phone' ? authApi.otpStart({ channel: 'phone', phone: normalisePhone(value) }) : authApi.otpStart({ channel: 'email', email: value.trim().toLowerCase() });

export function SignInMethodSheet({ change, onClose, methods, myId }: { change: MethodChange | null; onClose: () => void; methods: SignInMethod[]; myId: string }) {
  const { t } = useTranslation('profile');
  const online = useOnline();
  const adding = change?.action === 'add' ? change.kind : null;

  // How this account can sign in again when the server asks for it.
  const otpMethod = methods.find((m) => m.kind === 'phone') ?? methods.find((m) => m.kind === 'email') ?? null;
  const provider: OAuthProvider = methods.some((m) => m.kind === 'google') ? 'google' : 'apple';

  const [step, setStep] = useState<Step>('start');
  const [value, setValue] = useState('');
  const [otp, setOtp] = useState<OtpStart | null>(null);
  const [code, setCode] = useState('');
  const [mine, setMine] = useState('');
  const [myOtp, setMyOtp] = useState<OtpStart | null>(null);
  const [myCode, setMyCode] = useState('');

  const close = () => {
    onClose();
    setStep('start');
    setValue('');
    setOtp(null);
    setCode('');
    setMine('');
    setMyOtp(null);
    setMyCode('');
  };

  const apply = useMutation({
    mutationFn: (): Promise<Account> => {
      if (change?.action === 'remove') return settingsApi.unlinkMethod(change.method.kind);
      return settingsApi.linkMethod(otp?.requestId ?? '', code.trim());
    },
    onSuccess: (account) => {
      queryClient.setQueryData(qk.account, account);
      toast(t(change?.action === 'remove' ? 'methods.removed' : 'methods.added'), 'success');
      close();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'reauth_required') setStep('signin');
    },
  });

  const sendCode = useMutation({
    mutationFn: () => startCode(adding ?? 'phone', value),
    onSuccess: (res) => {
      setOtp(res);
      setCode('');
      setStep('code');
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
  const sendMyCode = useMutation({
    mutationFn: () => startCode(otpMethod?.kind === 'email' ? 'email' : 'phone', mine),
    onSuccess: (res) => {
      setMyOtp(res);
      setMyCode('');
    },
  });
  const signInAgain = useMutation({
    mutationFn: async () => adopt(await authApi.otpVerify(myOtp?.requestId ?? '', myCode.trim())),
    onSuccess: () => apply.mutate(),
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
      if (ok) apply.mutate();
    },
  });

  const errorText = (e: unknown) => {
    if (e instanceof ApiError) {
      if (e.code === 'wrong_code') return t('delete.wrongCode');
      if (e.code === 'expired_code') return t('delete.expiredCode');
      if (e.code === 'too_many_attempts') return t('delete.tooMany');
      if (e.code === 'method_in_use') return t('methods.inUse');
      if (e.code === 'last_method') return t('methods.last');
      if (e.code === 'reauth_required') return null;
    }
    return explain(e);
  };
  const applyError = apply.isError ? errorText(apply.error) : null;

  const title = step === 'signin' ? t('delete.signinTitle') : change?.action === 'remove' ? t('methods.removeTitle', { method: t(`account.method.${change.method.kind}`) }) : t(adding === 'email' ? 'methods.addEmail' : 'methods.addPhone');

  const footer =
    step === 'signin' ? (
      !otpMethod ? (
        <Button label={t(provider === 'google' ? 'delete.signinGoogle' : 'delete.signinApple')} loading={viaProvider.isPending || apply.isPending} disabled={!online} onPress={() => viaProvider.mutate()} />
      ) : myOtp ? (
        <Button label={t('delete.verify')} loading={signInAgain.isPending || apply.isPending} disabled={myCode.trim().length < 4 || !online} onPress={() => signInAgain.mutate()} />
      ) : (
        <Button label={t('delete.sendCode')} loading={sendMyCode.isPending} disabled={mine.trim().length < 5 || !online} onPress={() => sendMyCode.mutate()} />
      )
    ) : change?.action === 'remove' ? (
      <View style={{ gap: 8 }}>
        <Button label={t('methods.remove')} kind="danger" loading={apply.isPending} disabled={!online} onPress={() => apply.mutate()} />
        <Button label={t('common:cancel')} kind="outline" disabled={apply.isPending} onPress={close} />
      </View>
    ) : step === 'code' ? (
      <Button label={t('methods.add')} loading={apply.isPending} disabled={code.trim().length < 4 || !online} onPress={() => apply.mutate()} />
    ) : (
      <Button label={t('delete.sendCode')} loading={sendCode.isPending} disabled={value.trim().length < 5 || !online} onPress={() => sendCode.mutate()} />
    );

  return (
    <Sheet visible={!!change} onClose={apply.isPending ? () => {} : close} title={title} footer={footer}>
      <View style={{ gap: 12, paddingBottom: 8 }}>
        {step === 'signin' ? (
          otpMethod ? (
            <>
              <Text color="ink2">{t(otpMethod.kind === 'phone' ? 'delete.signinPhone' : 'delete.signinEmail', { hint: otpMethod.label })}</Text>
              <Field
                label={otpMethod.kind === 'phone' ? t('delete.phone') : t('delete.email')}
                value={mine}
                onChangeText={(v) => {
                  setMine(v);
                  if (myOtp) setMyOtp(null);
                }}
                keyboardType={otpMethod.kind === 'phone' ? 'phone-pad' : 'email-address'}
                autoCapitalize="none"
                icon={otpMethod.kind === 'phone' ? 'phone' : 'mail'}
                error={sendMyCode.isError ? errorText(sendMyCode.error) : null}
              />
              {myOtp ? (
                <Field label={t('delete.code')} value={myCode} onChangeText={setMyCode} keyboardType="number-pad" maxLength={6} autoFocus error={signInAgain.isError ? errorText(signInAgain.error) : applyError} help={myOtp.devCode ? t('delete.devCode', { code: myOtp.devCode }) : t('delete.codeSent')} />
              ) : null}
            </>
          ) : (
            <>
              <Text color="ink2">{t('delete.signinProvider')}</Text>
              {viaProvider.isError || applyError ? (
                <Text color="dangerInk" accessibilityRole="alert">
                  {viaProvider.isError ? errorText(viaProvider.error) : applyError}
                </Text>
              ) : null}
            </>
          )
        ) : change?.action === 'remove' ? (
          <>
            <Text color="ink2">{t('methods.removeBody', { label: change.method.label })}</Text>
            {applyError ? (
              <Text color="dangerInk" accessibilityRole="alert">
                {applyError}
              </Text>
            ) : null}
          </>
        ) : (
          <>
            <Text color="ink2">{t(adding === 'email' ? 'methods.addEmailBody' : 'methods.addPhoneBody')}</Text>
            <Field
              label={adding === 'email' ? t('delete.email') : t('delete.phone')}
              value={value}
              onChangeText={(v) => {
                setValue(v);
                if (otp) {
                  setOtp(null);
                  setStep('start');
                }
              }}
              keyboardType={adding === 'email' ? 'email-address' : 'phone-pad'}
              autoCapitalize="none"
              icon={adding === 'email' ? 'mail' : 'phone'}
              error={sendCode.isError ? errorText(sendCode.error) : null}
            />
            {step === 'code' && otp ? (
              <Field label={t('delete.code')} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} autoFocus error={applyError} help={otp.devCode ? t('delete.devCode', { code: otp.devCode }) : t('delete.codeSent')} />
            ) : null}
          </>
        )}
      </View>
    </Sheet>
  );
}

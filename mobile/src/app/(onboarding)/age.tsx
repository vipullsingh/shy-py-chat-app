// O4 Age check. Spec: docs/screens/O4.md. Design: design/screens/light/O4-*.svg
// Date of birth with no default. Under 18 ends on a closed screen with no way back.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, View } from 'react-native';

import { ApiError } from '@/api/client';
import { onboardingApi } from '@/api/onboarding';
import { advance, recoverStep, STEP_NUMBER } from '@/features/onboarding/flow';
import { PickerSheet } from '@/features/onboarding/PickerSheet';
import { OnboardingShell } from '@/features/onboarding/Shell';
import { useOnline } from '@/lib/online';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme';
import { Button, Dialog, Field, Icon, Screen, Text } from '@/ui';

const MONTHS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'] as const;
type Month = (typeof MONTHS)[number];

/** The date as YYYY-MM-DD when day, month and year form a real, past date. Otherwise null. */
function toBirthDate(day: string, month: Month | null, year: string): string | null {
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (!month || !Number.isInteger(d) || !Number.isInteger(y) || year.length !== 4 || d < 1 || y < 1900) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (date.getTime() > Date.now()) return null;
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function AdultsOnly() {
  const { c } = useTheme();
  const { t } = useTranslation('onboarding');
  // No way back to change the date: swallow the Android back button.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);
  return (
    <Screen padded footer={<Button kind="outline" label={t('age.closed.signOut')} onPress={() => void useAuth.getState().signOut({ remote: true })} />}>
      <View style={{ flex: 1, justifyContent: 'center', gap: 12 }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center', marginBottom: 6 }}>
          <Icon name="lock" size={34} color={c.ink2} />
        </View>
        <Text variant="display" accessibilityRole="header">
          {t('age.closed.title')}
        </Text>
        <Text color="ink2">{t('age.closed.body')}</Text>
        <Text color="ink2">{t('age.closed.support')}</Text>
      </View>
    </Screen>
  );
}

export default function O4Age() {
  const { c } = useTheme();
  const { t, i18n } = useTranslation('onboarding');
  const online = useOnline();
  const [day, setDay] = useState('');
  const [month, setMonth] = useState<Month | null>(null);
  const [year, setYear] = useState('');
  const [monthOpen, setMonthOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);

  const locale = i18n.language === 'hi' ? 'hi-IN' : 'en-IN';
  const monthName = (m: Month) => new Date(Date.UTC(2000, Number(m) - 1, 1)).toLocaleDateString(locale, { month: 'long', timeZone: 'UTC' });
  const birthDate = toBirthDate(day, month, year);
  const complete = !!day && !!month && year.length === 4;
  const pretty = birthDate ? new Date(`${birthDate}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';

  const submit = async () => {
    if (!birthDate || busy) return;
    setConfirm(false);
    setBusy(true);
    setError(null);
    try {
      const res = await onboardingApi.age(birthDate);
      await advance(res.onboardingStep);
    } catch (e) {
      if (recoverStep(e)) return;
      if (e instanceof ApiError && e.code === 'underage') setClosed(true);
      else if (e instanceof ApiError && e.isNetwork) setError(t('common:error.network'));
      else if (e instanceof ApiError && e.code === 'validation') setError(t('age.invalid'));
      else setError(t('common:error.generic'));
    } finally {
      setBusy(false);
    }
  };

  if (closed) return <AdultsOnly />;

  return (
    <OnboardingShell
      step={STEP_NUMBER.age}
      title={t('age.title')}
      sub={t('age.sub')}
      footer={
        <Button
          label={t('common:continue')}
          loading={busy}
          disabled={!complete || !online}
          onPress={() => {
            if (!birthDate) setError(t('age.invalid'));
            else setConfirm(true);
          }}
        />
      }>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Field
          style={{ flex: 2 }}
          label={t('age.day')}
          placeholder={t('age.dayPlaceholder')}
          value={day}
          onChangeText={(v) => {
            setDay(v.replace(/\D/g, '').slice(0, 2));
            setError(null);
          }}
          keyboardType="number-pad"
          maxLength={2}
        />
        <Field style={{ flex: 3 }} label={t('age.month')} placeholder={t('age.month')} value={month ? monthName(month) : ''} rightIcon="down" onPress={() => setMonthOpen(true)} />
        <Field
          style={{ flex: 2.4 }}
          label={t('age.year')}
          placeholder={t('age.yearPlaceholder')}
          value={year}
          onChangeText={(v) => {
            setYear(v.replace(/\D/g, '').slice(0, 4));
            setError(null);
          }}
          keyboardType="number-pad"
          maxLength={4}
        />
      </View>
      {error ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Icon name="warn" size={18} color={c.dangerInk} />
          <Text variant="label" color="dangerInk" style={{ flex: 1 }}>
            {error}
          </Text>
        </View>
      ) : null}
      <View style={{ gap: 10, marginTop: 4 }}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Icon name="eye" size={18} color={c.ink3} />
          <Text variant="label" weight="regular" color="ink2" style={{ flex: 1 }}>
            {t('age.privacy')}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Icon name="lock" size={18} color={c.ink3} />
          <Text variant="label" weight="regular" color="ink2" style={{ flex: 1 }}>
            {t('age.locked')}
          </Text>
        </View>
      </View>

      <PickerSheet visible={monthOpen} onClose={() => setMonthOpen(false)} title={t('age.month')} options={MONTHS.map((m) => ({ value: m, label: monthName(m) }))} value={month} onPick={(m) => { setMonth(m); setError(null); }} />
      <Dialog
        visible={confirm}
        onClose={() => setConfirm(false)}
        title={t('age.confirmTitle', { date: pretty })}
        message={t('age.confirmBody')}
        actions={
          <>
            <Button label={t('age.confirmYes')} onPress={() => void submit()} />
            <Button kind="ghost" height={44} full label={t('age.confirmEdit')} onPress={() => setConfirm(false)} />
          </>
        }
      />
    </OnboardingShell>
  );
}

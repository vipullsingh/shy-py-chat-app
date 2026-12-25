// i18next setup. Every user-facing string lives in en/<area>.json and hi/<area>.json (one file per namespace):
//   const { t } = useTranslation('home');  t('feed.empty')   or   t('common:retry')
// Keep keys alphabetical inside each namespace and add both languages in the same change.
import { getLocales } from 'expo-localization';
import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';

import { prefs } from '@/lib/storage';

import enCommon from './en/common.json';
import enOnboarding from './en/onboarding.json';
import enHome from './en/home.json';
import enCalls from './en/calls.json';
import enClubs from './en/clubs.json';
import enChats from './en/chats.json';
import enProfile from './en/profile.json';
import enMoney from './en/money.json';
import enSafety from './en/safety.json';
import hiCommon from './hi/common.json';
import hiOnboarding from './hi/onboarding.json';
import hiHome from './hi/home.json';
import hiCalls from './hi/calls.json';
import hiClubs from './hi/clubs.json';
import hiChats from './hi/chats.json';
import hiProfile from './hi/profile.json';
import hiMoney from './hi/money.json';
import hiSafety from './hi/safety.json';

const en = { common: enCommon, onboarding: enOnboarding, home: enHome, calls: enCalls, clubs: enClubs, chats: enChats, profile: enProfile, money: enMoney, safety: enSafety };
const hi = { common: hiCommon, onboarding: hiOnboarding, home: hiHome, calls: hiCalls, clubs: hiClubs, chats: hiChats, profile: hiProfile, money: hiMoney, safety: hiSafety };

export const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
] as const;
export type AppLanguage = (typeof LANGUAGES)[number]['code'];

export const NAMESPACES = ['common', 'onboarding', 'home', 'calls', 'clubs', 'chats', 'profile', 'money', 'safety'] as const;

const KEY = 'shypy.lang';
const i18n = createInstance();

function deviceLanguage(): AppLanguage {
  try {
    return getLocales()[0]?.languageCode === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

void i18n.use(initReactI18next).init({
  resources: { en, hi },
  lng: deviceLanguage(),
  fallbackLng: 'en',
  ns: NAMESPACES as unknown as string[],
  defaultNS: 'common',
  interpolation: { escapeValue: false },
  returnNull: false,
});

// Apply the saved choice once storage answers.
void prefs.get(KEY).then((saved) => {
  if ((saved === 'en' || saved === 'hi') && saved !== i18n.language) void i18n.changeLanguage(saved);
});

export function setLanguage(lang: AppLanguage): void {
  void i18n.changeLanguage(lang);
  void prefs.set(KEY, lang);
}

export const currentLanguage = (): AppLanguage => (i18n.language === 'hi' ? 'hi' : 'en');

export default i18n;

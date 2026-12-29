// GET /meta: static reference data (languages, states, categories, interests, illustrations...).
// Public: no session needed. Contract: docs/api.md "Meta and auth".
import { api } from './client';

export type KeyName = { key: string; name: string };
export type MetaLanguage = { code: string; name: string; nativeName: string };

export type MetaNameKind = 'states' | 'interests' | 'interestGroups' | 'categories' | 'starterPrompts' | 'clubCategories' | 'complimentTags' | 'presetClubRules';

export type Meta = {
  minVersion: { ios: string; android: string };
  languages: MetaLanguage[];
  states: string[];
  categories: KeyName[];
  interestGroups: { name: string; items: string[] }[];
  starterPrompts: KeyName[];
  illustrations: string[];
  reportReasons: KeyName[];
  complimentTags: KeyName[];
  clubCategories: KeyName[];
  presetClubRules: string[];
  supportServices: { name: string; phone: string }[];
  grievanceOfficer: { name: string; email: string; address: string };
  /** Sign-in methods that work on this server (O2). Absent on an older server. */
  signIn?: { phone: boolean; email: boolean; google: boolean; apple: boolean };
  /** Where shared links point, e.g. https://shypy.in. */
  shareBaseUrl?: string;
  /** Hindi names, keyed by the English name (or by the key for key-name lists). */
  hi?: Partial<Record<MetaNameKind, Record<string, string>>>;
};

export const metaApi = {
  get: () => api.get<Meta>('/meta', undefined, { anonymous: true }),
};

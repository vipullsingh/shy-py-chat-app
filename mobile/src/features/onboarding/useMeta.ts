// Reference data from GET /meta, cached for the session. Used by onboarding and home.
import { useQuery } from '@tanstack/react-query';

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { metaApi, type Meta, type MetaNameKind } from '@/api/meta';

export function useMeta() {
  return useQuery<Meta>({ queryKey: ['meta'], queryFn: metaApi.get, staleTime: 60 * 60_000, gcTime: 24 * 60 * 60_000 });
}

/** Display name of a language code, e.g. "hi" -> "Hindi" (falls back to the code). */
export function languageName(meta: Meta | undefined, code: string | null | undefined): string {
  if (!code) return '';
  return meta?.languages.find((l) => l.code === code)?.name ?? code.toUpperCase();
}

/**
 * Names from /meta in the app language. Stored values stay English (or keys); this only changes what is shown:
 *   const names = useNames();  names.state(user.state)  names.interest('Cricket')  names.category('advice')
 * Anything without a Hindi name falls back to the English one.
 */
export function useNames() {
  const { i18n } = useTranslation();
  const meta = useMeta().data;
  const hindi = i18n.language === 'hi';
  return useMemo(() => {
    const plain = (kind: MetaNameKind) => (name: string | null | undefined) => (!name ? '' : ((hindi ? meta?.hi?.[kind]?.[name] : undefined) ?? name));
    const keyed = (kind: 'categories' | 'starterPrompts' | 'clubCategories' | 'complimentTags') => (key: string | null | undefined) =>
      !key ? '' : ((hindi ? meta?.hi?.[kind]?.[key] : undefined) ?? meta?.[kind]?.find((k) => k.key === key)?.name ?? key);
    return {
      state: plain('states'),
      interest: plain('interests'),
      interestGroup: plain('interestGroups'),
      /** A club rule: preset rules have a Hindi form, custom ones are shown as written. */
      clubRule: plain('presetClubRules'),
      category: keyed('categories'),
      starterPrompt: keyed('starterPrompts'),
      clubCategory: keyed('clubCategories'),
      complimentTag: keyed('complimentTags'),
    };
  }, [meta, hindi]);
}

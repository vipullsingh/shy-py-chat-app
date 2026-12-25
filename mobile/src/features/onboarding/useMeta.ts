// Reference data from GET /meta, cached for the session. Used by onboarding and home.
import { useQuery } from '@tanstack/react-query';

import { metaApi, type Meta } from '@/api/meta';

export function useMeta() {
  return useQuery<Meta>({ queryKey: ['meta'], queryFn: metaApi.get, staleTime: 60 * 60_000, gcTime: 24 * 60 * 60_000 });
}

/** Display name of a language code, e.g. "hi" -> "Hindi" (falls back to the code). */
export function languageName(meta: Meta | undefined, code: string | null | undefined): string {
  if (!code) return '';
  return meta?.languages.find((l) => l.code === code)?.name ?? code.toUpperCase();
}

/** Display name of a topic category key. */
export function categoryName(meta: Meta | undefined, key: string | null | undefined): string {
  if (!key) return '';
  return meta?.categories.find((k) => k.key === key)?.name ?? key;
}

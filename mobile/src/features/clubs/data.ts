// Query keys, hooks and cache updates for clubs (K1–K6).
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { clubsApi, type ClubRole, type ClubSection } from '@/api/clubs';
import { ApiError } from '@/api/client';
import type { Meta } from '@/api/meta';
import type { Club, ClubBrief, ClubMessage } from '@/api/models';
import { flat, mapPages, type Inf } from '@/features/chats/data';
import { errorCode, showError } from '@/features/chats/errors';
import { queryClient } from '@/state/query';
import { toast } from '@/state/ui';
import type { IconName } from '@/ui';

export const clubKeys = {
  all: ['clubs'] as const,
  lists: ['clubs', 'list'] as const,
  list: (section: ClubSection, category = '', q = '') => ['clubs', 'list', section, category, q] as const,
  one: (id: string) => ['clubs', 'one', id] as const,
  messages: (id: string) => ['clubs', 'messages', id] as const,
  topics: (id: string) => ['clubs', 'topics', id] as const,
  membersAll: (id: string) => ['clubs', 'members', id] as const,
  members: (id: string, role: string, q: string) => ['clubs', 'members', id, role, q] as const,
  joinRequests: (id: string) => ['clubs', 'join-requests', id] as const,
  bans: (id: string) => ['clubs', 'bans', id] as const,
  reports: (id: string) => ['clubs', 'reports', id] as const,
};

export function useClubList(section: ClubSection, opts: { category?: string; q?: string; enabled?: boolean } = {}) {
  return useInfiniteQuery({
    queryKey: clubKeys.list(section, opts.category ?? '', opts.q ?? ''),
    queryFn: ({ pageParam }) => clubsApi.list({ section, category: opts.category || undefined, q: opts.q || undefined, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: opts.enabled ?? true,
  });
}

export function useClub(id: string) {
  return useQuery({ queryKey: clubKeys.one(id), queryFn: () => clubsApi.get(id), enabled: !!id });
}

export function useClubMessages(id: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: clubKeys.messages(id),
    queryFn: ({ pageParam }) => clubsApi.messages(id, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: enabled && !!id,
  });
}

/** A club changed (joined, left, muted): update every list and the club page. */
export function applyBrief(brief: ClubBrief): void {
  queryClient.setQueryData<Club>(clubKeys.one(brief.id), (cur) => (cur ? { ...cur, ...brief } : cur));
  queryClient.setQueriesData<Inf<ClubBrief>>({ queryKey: clubKeys.lists }, (data) => mapPages(data, (items) => items.map((c) => (c.id === brief.id ? { ...c, ...brief } : c))));
}

export function upsertClubMessage(msg: ClubMessage): void {
  queryClient.setQueryData<Inf<ClubMessage>>(clubKeys.messages(msg.clubId), (data) => {
    if (!data) return data;
    const exists = flat(data).some((m) => m.id === msg.id);
    return mapPages(data, (items, i) => (exists ? items.map((m) => (m.id === msg.id ? msg : m)) : i === 0 ? [msg, ...items] : items));
  });
}
export function patchClubMessage(clubId: string, id: string, fn: (m: ClubMessage) => ClubMessage): void {
  queryClient.setQueryData<Inf<ClubMessage>>(clubKeys.messages(clubId), (data) => mapPages(data, (items) => items.map((m) => (m.id === id ? fn(m) : m))));
}
export function removeClubMessage(clubId: string, id: string): void {
  queryClient.setQueryData<Inf<ClubMessage>>(clubKeys.messages(clubId), (data) => mapPages(data, (items) => items.filter((m) => m.id !== id)));
}

/** Clubs the server said are full, remembered for this session so cards can show "Full". */
const fullClubs = new Set<string>();
export const isKnownFull = (id: string) => fullClubs.has(id);

/** Join, leave and mute with the same messages everywhere (K1 cards, K2 header and menu). */
export function useClubActions() {
  const { t } = useTranslation('clubs');
  const refreshLists = () => void queryClient.invalidateQueries({ queryKey: clubKeys.lists });

  const join = useMutation({
    mutationFn: (club: ClubBrief) => clubsApi.join(club.id),
    onSuccess: (brief, club) => {
      applyBrief(brief);
      refreshLists();
      void queryClient.invalidateQueries({ queryKey: clubKeys.one(club.id) });
      void queryClient.invalidateQueries({ queryKey: clubKeys.messages(club.id) });
      toast(brief.myStatus === 'requested' ? t('join.requested') : t('join.joined', { name: club.name }), 'success');
    },
    onError: (e, club) => {
      const code = errorCode(e) ?? '';
      const reason = e instanceof ApiError && typeof e.details.reason === 'string' ? e.details.reason : '';
      if (code.includes('full') || reason.includes('full')) {
        fullClubs.add(club.id);
        queryClient.setQueryData<Club>(clubKeys.one(club.id), (cur) => (cur ? { ...cur, full: true } : cur));
        refreshLists();
        toast(t('join.full'), 'error');
      } else if (code === 'conflict') {
        refreshLists();
        void queryClient.invalidateQueries({ queryKey: clubKeys.one(club.id) });
      } else showError(e);
    },
  });
  const leave = useMutation({
    mutationFn: (club: ClubBrief) => clubsApi.leave(club.id),
    onSuccess: (brief, club) => {
      applyBrief(brief && typeof brief === 'object' ? brief : { ...club, myRole: null, myStatus: null });
      refreshLists();
      toast(t('leave.done', { name: club.name }));
    },
    onError: (e) => showError(e),
  });
  const mute = useMutation({
    mutationFn: ({ club, muted }: { club: ClubBrief; muted: boolean }) => clubsApi.mute(club.id, muted),
    onMutate: ({ club, muted }) => applyBrief({ ...club, muted }),
    onSuccess: (brief, { club, muted }) => {
      if (brief && typeof brief === 'object') applyBrief(brief);
      toast(muted ? t('mute.on', { name: club.name }) : t('mute.off', { name: club.name }));
    },
    onError: (e, { club, muted }) => {
      applyBrief({ ...club, muted: !muted });
      showError(e);
    },
  });
  return { join, leave, mute };
}

const CATEGORY_ICONS: Record<string, IconName> = { languages: 'globe', language: 'globe', music: 'music', gaming: 'game', games: 'game', advice: 'chat', tech: 'code', technology: 'code', lifestyle: 'cup', books: 'book', study: 'book', poetry: 'book', movies: 'video', sports: 'bolt', careers: 'doc' };
export const categoryIcon = (key: string | null | undefined): IconName => CATEGORY_ICONS[String(key ?? '').toLowerCase()] ?? 'users';
export const clubCategoryName = (meta: Meta | undefined, key: string | null | undefined): string => (key ? (meta?.clubCategories?.find((k) => k.key === key)?.name ?? key) : '');

export type { ClubRole };

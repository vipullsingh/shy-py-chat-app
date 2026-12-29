// K5 Members and roles. Spec: docs/screens/K5.md. Design: design/screens/light/K5-*.svg
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';

import { clubsApi, type ClubRole, type MuteFor } from '@/api/clubs';
import type { Member, UserBrief } from '@/api/models';
import { ActionSheet } from '@/features/chats/ActionSheet';
import { flat } from '@/features/chats/data';
import { showError } from '@/features/chats/errors';
import { avatarUri, compact, dayLabel, monthYear, useDebounced, useMyId, useNow, useSlow } from '@/features/chats/format';
import { clubKeys, useClub } from '@/features/clubs/data';
import { can, canModerate } from '@/features/clubs/permissions';
import { useOnline } from '@/lib/online';
import { queryClient, toast, useLimit, useUI } from '@/state';
import { border, useTheme } from '@/theme';
import { Avatar, Button, Chip, Dialog, EmptyState, ErrorRetry, Field, IconButton, RatingText, Screen, SectionLabel, SkeletonList, Tag, Text, TopBar } from '@/ui';
import { useNames } from '@/features/onboarding/useMeta';

type RoleFilter = '' | ClubRole;
const FILTERS: RoleFilter[] = ['', 'leader', 'admin', 'member'];

export default function K5Members() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = String(rawId ?? '');
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const names = useNames();
  const online = useOnline();
  const myId = useMyId();
  const maxAdmins = useLimit('clubAdminsMax', 10);
  const banReasonMax = useLimit('clubBanReasonMax', 140);
  const club = useClub(id).data;
  const myRole = club?.myRole ?? null;

  const [role, setRole] = useState<RoleFilter>('');
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim(), 300);
  const [menu, setMenu] = useState<Member | null>(null);
  const [banFor, setBanFor] = useState<Member | null>(null);
  const [banReason, setBanReason] = useState('');
  const [busyRequest, setBusyRequest] = useState<string | null>(null);

  const members = useInfiniteQuery({
    queryKey: clubKeys.members(id, role, q),
    queryFn: ({ pageParam }) => clubsApi.members(id, { role, q: q || undefined, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: !!id,
  });
  const list = flat(members.data);
  const slow = useSlow(members.isLoading);
  const mayApprove = can(myRole, 'approveRequests');
  const requests = useQuery({ queryKey: clubKeys.joinRequests(id), queryFn: () => clubsApi.joinRequests(id), enabled: !!id && mayApprove });
  const waiting = requests.data?.items ?? [];

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: clubKeys.membersAll(id) });
    void queryClient.invalidateQueries({ queryKey: clubKeys.one(id) });
  };
  const decide = useMutation({
    mutationFn: ({ user, approve }: { user: UserBrief; approve: boolean }) => clubsApi.decideJoinRequest(id, user.id, approve),
    onMutate: ({ user }) => setBusyRequest(user.id),
    onSettled: () => setBusyRequest(null),
    onSuccess: (_r, { user, approve }) => {
      queryClient.setQueryData<typeof requests.data>(clubKeys.joinRequests(id), (cur) => (cur ? { ...cur, items: cur.items.filter((x) => x.user.id !== user.id) } : cur));
      if (approve) {
        toast(t('members.approved', { name: user.nickname }), 'success');
        refresh();
      }
    },
    onError: (e) => showError(e),
  });
  const update = useMutation({
    mutationFn: ({ member, patch }: { member: Member; patch: { role?: 'admin' | 'member'; muteFor?: MuteFor | null }; done: string }) => clubsApi.updateMember(id, member.user.id, patch),
    onSuccess: (_r, { done }) => {
      toast(done, 'success');
      refresh();
    },
    onError: (e, { patch }) => showError(e, patch.role === 'admin' ? { message: t('members.adminLimit', { count: maxAdmins }), plus: false } : {}),
  });
  const ban = useMutation({
    mutationFn: (member: Member) => clubsApi.ban(id, member.user.id, banReason.trim()),
    onSuccess: (_r, member) => {
      toast(t('members.banned', { name: member.user.nickname }), 'success');
      setBanFor(null);
      setBanReason('');
      refresh();
      void queryClient.invalidateQueries({ queryKey: clubKeys.bans(id) });
    },
    onError: (e) => showError(e),
  });

  const now = useNow(60_000);
  const isMuted = (m: Member) => !!m.mutedUntil && Date.parse(m.mutedUntil) > now;
  const hasMenu = (m: Member) => m.user.id !== myId;

  const header = (
    <>
      <TopBar back title={t('members.title')} sub={club ? `${club.name} · ${compact(club.memberCount)}` : undefined} />
      <Field icon="search" placeholder={t('members.search')} value={query} onChangeText={setQuery} height={44} style={{ marginHorizontal: 20 }} rightIcon={query ? 'close' : undefined} rightLabel={t('home.clearSearch')} onRightPress={() => setQuery('')} />
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingVertical: 12 }}>
          {FILTERS.map((f) => (
            <Chip key={f || 'all'} label={t(`members.filter.${f || 'all'}`)} active={role === f} onPress={() => setRole(f)} />
          ))}
        </ScrollView>
      </View>
    </>
  );

  const requestsBlock =
    mayApprove && waiting.length > 0 && !q && !role ? (
      <View style={{ marginBottom: 20 }}>
        <SectionLabel>{t('members.joinRequests', { count: waiting.length })}</SectionLabel>
        <View style={{ borderRadius: 22, borderWidth: border.hairline, borderColor: c.line, backgroundColor: c.surface, overflow: 'hidden' }}>
          {waiting.map(({ user }, i) => (
            <View key={user.id} style={{ borderTopWidth: i === 0 ? 0 : border.hairline, borderTopColor: c.line, padding: 12, gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Avatar name={user.nickname} uri={avatarUri(user)} size={36} online={user.online} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text weight="semibold" numberOfLines={1}>
                    {user.nickname}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <RatingText value={user.rating} />
                    {user.state ? (
                      <Text variant="caption" color="ink2" numberOfLines={1} style={{ flexShrink: 1 }}>
                        {names.state(user.state)}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <IconButton icon="user" label={t('members.viewProfileOf', { name: user.nickname })} color={c.ink2} size={20} onPress={() => router.push(`/user/${user.id}`)} />
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' }}>
                <Button label={t('common:decline')} kind="outline" height={36} onPress={() => decide.mutate({ user, approve: false })} disabled={!online || busyRequest === user.id} accessibilityLabel={t('members.declineA11y', { name: user.nickname })} />
                <Button label={t('members.approve')} height={36} onPress={() => decide.mutate({ user, approve: true })} loading={busyRequest === user.id} disabled={!online} accessibilityLabel={t('members.approveA11y', { name: user.nickname })} />
              </View>
            </View>
          ))}
        </View>
      </View>
    ) : null;

  let body;
  if (members.isLoading && !slow) body = <SkeletonList count={7} height={52} />;
  else if (members.isError || slow) body = <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void members.refetch()} />;
  else
    body = (
      <FlatList
        data={list}
        keyExtractor={(m) => m.user.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={members.isRefetching && !members.isFetchingNextPage} onRefresh={() => { void members.refetch(); void requests.refetch(); }} tintColor={c.primary} colors={[c.primary]} />}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (members.hasNextPage && !members.isFetchingNextPage) void members.fetchNextPage();
        }}
        ListHeaderComponent={
          <>
            {requestsBlock}
            {list.length ? <SectionLabel>{t('members.members')}</SectionLabel> : null}
          </>
        }
        ListEmptyComponent={q || role ? <EmptyState icon="search" title={t('members.noResultsTitle')} message={t('members.noResults')} actionLabel={t('members.showAll')} onAction={() => { setQuery(''); setRole(''); }} /> : <EmptyState icon="users" title={t('members.emptyTitle')} message={t('members.empty')} />}
        ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.line, marginLeft: 64 }} />}
        renderItem={({ item, index }) => {
          const me = item.user.id === myId;
          const muted = isMuted(item);
          const first = index === 0;
          const last = index === list.length - 1;
          return (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                minHeight: 58,
                paddingLeft: 12,
                paddingRight: 4,
                paddingVertical: 6,
                backgroundColor: c.surface,
                borderLeftWidth: border.hairline,
                borderRightWidth: border.hairline,
                borderTopWidth: first ? border.hairline : 0,
                borderBottomWidth: last ? border.hairline : 0,
                borderColor: c.line,
                borderTopLeftRadius: first ? 22 : 0,
                borderTopRightRadius: first ? 22 : 0,
                borderBottomLeftRadius: last ? 22 : 0,
                borderBottomRightRadius: last ? 22 : 0,
              }}>
              <Avatar name={item.user.nickname} uri={avatarUri(item.user)} size={36} online={item.user.online} />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                  <Text weight="semibold" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {item.user.nickname}
                  </Text>
                  {item.role !== 'member' ? <Tag label={t(`role.${item.role}`)} tone={item.role === 'leader' ? 'gold' : 'soft'} icon={item.role === 'leader' ? 'crown' : undefined} /> : null}
                  {me ? <Tag label={t('members.you')} tone="muted" /> : null}
                  {muted && item.mutedUntil ? <Tag label={t('members.mutedUntil', { when: dayLabel(item.mutedUntil, true) })} tone="accent" icon="micoff" /> : null}
                </View>
                <Text variant="caption" color="ink2" numberOfLines={1}>
                  {item.role === 'leader' ? t('members.leaderSince', { when: monthYear(item.joinedAt) }) : t('members.joined', { when: monthYear(item.joinedAt) })}
                </Text>
              </View>
              {hasMenu(item) ? <IconButton icon="more" label={t('members.actionsFor', { name: item.user.nickname })} color={c.ink2} size={22} onPress={() => setMenu(item)} /> : <View style={{ width: 8 }} />}
            </View>
          );
        }}
        ListFooterComponent={members.isFetchingNextPage ? <SkeletonList count={2} height={48} style={{ paddingHorizontal: 0 }} /> : undefined}
      />
    );

  const m = menu;
  const mod = !!m && canModerate(myRole, m.role);
  const name = m?.user.nickname ?? '';
  return (
    <Screen header={header}>
      {body}
      <ActionSheet
        visible={!!m}
        onClose={() => setMenu(null)}
        title={name}
        actions={
          m
            ? [
                { key: 'profile', icon: 'user', label: t('members.viewProfile'), onPress: () => router.push(`/user/${m.user.id}`) },
                can(myRole, 'manageAdmins') && m.role === 'member' && { key: 'admin', icon: 'crown', label: t('members.makeAdmin'), sub: t('members.makeAdminHint', { count: maxAdmins }), disabled: !online, onPress: () => update.mutate({ member: m, patch: { role: 'admin' }, done: t('members.madeAdmin', { name }) }) },
                can(myRole, 'manageAdmins') && m.role === 'admin' && { key: 'unadmin', icon: 'user', label: t('members.removeAdmin'), disabled: !online, onPress: () => update.mutate({ member: m, patch: { role: 'member' }, done: t('members.removedAdmin', { name }) }) },
                ...(mod && !isMuted(m) ? (['1h', '1d', '7d'] as const).map((d) => ({ key: `mute-${d}`, icon: 'micoff' as const, label: t(`members.mute.${d}`), disabled: !online, onPress: () => update.mutate({ member: m, patch: { muteFor: d }, done: t('members.mutedDone', { name }) }) })) : []),
                mod && isMuted(m) && { key: 'unmute', icon: 'mic', label: t('members.unmute'), disabled: !online, onPress: () => update.mutate({ member: m, patch: { muteFor: null }, done: t('members.unmutedDone', { name }) }) },
                mod && { key: 'ban', icon: 'block', label: t('members.ban'), danger: true, disabled: !online, onPress: () => setBanFor(m) },
                { key: 'report', icon: 'flag', label: t('common:report'), danger: true, onPress: () => useUI.getState().openReport({ type: 'profile', id: m.user.id, userId: m.user.id, nickname: name }) },
                { key: 'block', icon: 'block', label: t('members.blockPerson'), sub: t('members.blockHint'), danger: true, onPress: () => useUI.getState().openBlock({ userId: m.user.id, nickname: name, onBlocked: refresh }) },
              ]
            : []
        }
      />
      <Dialog
        visible={!!banFor}
        onClose={() => setBanFor(null)}
        title={t('members.banTitle', { name: banFor?.user.nickname ?? '' })}
        message={t('members.banMessage')}
        actions={
          <>
            <Button label={t('members.ban')} kind="danger" icon="block" onPress={() => banFor && ban.mutate(banFor)} loading={ban.isPending} disabled={banReason.trim().length < 3 || !online} />
            <Button label={t('common:cancel')} kind="ghost" onPress={() => setBanFor(null)} />
          </>
        }>
        <Field label={t('members.banReason')} placeholder={t('members.banReasonPlaceholder')} value={banReason} onChangeText={setBanReason} maxLength={banReasonMax} counter multiline height={80} />
      </Dialog>
    </Screen>
  );
}

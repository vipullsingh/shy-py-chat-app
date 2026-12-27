// K6 Club settings and reports. Spec: docs/screens/K6.md. Design: design/screens/light/K6-*.svg
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { ApiError, type Page } from '@/api/client';
import { clubsApi, type ClubAccess, type ClubPatch, type ClubReport, type ReportAction, type RoomStarters } from '@/api/clubs';
import type { Club, Member } from '@/api/models';
import { uploadsApi } from '@/api/uploads';
import { ActionSheet } from '@/features/chats/ActionSheet';
import { flat } from '@/features/chats/data';
import { showError } from '@/features/chats/errors';
import { avatarUri, shortAgo, useSlow } from '@/features/chats/format';
import { clubKeys, useClub } from '@/features/clubs/data';
import { OptionList, OptionSheet } from '@/features/clubs/OptionSheet';
import { can } from '@/features/clubs/permissions';
import { useMeta , useNames } from '@/features/onboarding/useMeta';
import { useOnline } from '@/lib/online';
import { queryClient, toast, useLimit } from '@/state';
import { useTheme } from '@/theme';
import { Avatar, Button, Card, ChipFlow, Cover, Dialog, EmptyState, ErrorRetry, Field, Icon, ListGroup, ListRow, Screen, SectionLabel, Sheet, SkeletonList, Tag, Text, TopBar } from '@/ui';

const SLOW_STEPS = [0, 5, 10, 15, 30, 60] as const;
const ACCESS: ClubAccess[] = ['public', 'request', 'private'];
const STARTERS: RoomStarters[] = ['members', 'admins', 'leader'];

function EditSheet({ club, visible, onClose, onSave, saving }: { club: Club; visible: boolean; onClose: () => void; onSave: (patch: ClubPatch, onRejected: (field: 'name' | 'description', text: string) => void) => void; saving: boolean }) {
  const { t } = useTranslation('clubs');
  const names = useNames();
  const meta = useMeta().data;
  const online = useOnline();
  const [name, setName] = useState(club.name);
  const [description, setDescription] = useState(club.description);
  const [language, setLanguage] = useState(club.language);
  const [category, setCategory] = useState(club.category);
  const [access, setAccess] = useState<ClubAccess>(club.access);
  const [cover, setCover] = useState<{ uri: string; uploadId: string | null; busy: boolean } | null>(null);
  const [errors, setErrors] = useState<{ name?: string; description?: string }>({});

  const pickCover = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, allowsEditing: true, aspect: [16, 9] });
      const uri = res.canceled ? null : res.assets?.[0]?.uri;
      if (!uri) return;
      setCover({ uri, uploadId: null, busy: true });
      try {
        const up = await uploadsApi.image(uri, 'cover');
        setCover({ uri, uploadId: up.uploadId, busy: false });
      } catch (e) {
        setCover(null);
        showError(e, { message: e instanceof ApiError && e.code === 'content_rejected' ? t('create.coverRejected') : undefined });
      }
    } catch {
      toast(t('create.coverFailed'), 'error');
    }
  };
  const save = () => {
    const patch: ClubPatch = {};
    if (name.trim() !== club.name) patch.name = name.trim();
    if (description.trim() !== club.description) patch.description = description.trim();
    if (language !== club.language) patch.language = language;
    if (category !== club.category) patch.category = category;
    if (access !== club.access) patch.access = access;
    if (cover?.uploadId) patch.coverUploadId = cover.uploadId;
    if (Object.keys(patch).length === 0) return onClose();
    onSave(patch, (field, text) => setErrors({ [field]: text }));
  };

  const nameMax = useLimit('clubNameMax', 40);
  const descMax = useLimit('clubDescMax', 300);

  return (
    <Sheet visible={visible} onClose={onClose} title={t('settings.editTitle')} footer={<Button label={t('common:save')} onPress={save} loading={saving} disabled={!online || name.trim().length < 3 || !!cover?.busy} />}>
      <View style={{ gap: 16 }}>
        <Pressable onPress={() => void pickCover()} accessibilityRole="button" accessibilityLabel={t('create.changeCover')}>
          <Cover seed={club.name} uri={cover?.uri ?? club.coverUrl} height={96} radius={18} icon="image" />
          <Tag label={cover?.busy ? t('create.cover.uploading') : t('create.changeCover')} tone="muted" icon="image" style={{ position: 'absolute', left: 10, bottom: 10 }} />
        </Pressable>
        <Field label={t('create.name')} value={name} onChangeText={(v) => { setName(v); setErrors({}); }} maxLength={nameMax} counter error={errors.name} />
        <Field label={t('create.description')} value={description} onChangeText={(v) => { setDescription(v); setErrors({}); }} maxLength={descMax} counter multiline height={96} error={errors.description} />
        <View>
          <SectionLabel>{t('create.language')}</SectionLabel>
          <ChipFlow options={(meta?.languages ?? [{ code: club.language, name: club.language.toUpperCase(), nativeName: '' }]).map((l) => ({ value: l.code, label: l.name }))} value={[language]} onToggle={setLanguage} />
        </View>
        <View>
          <SectionLabel>{t('create.category')}</SectionLabel>
          <ChipFlow options={(meta?.clubCategories ?? [{ key: club.category, name: club.category }]).map((k) => ({ value: k.key, label: names.clubCategory(k.key) }))} value={[category]} onToggle={setCategory} />
        </View>
        <View>
          <SectionLabel>{t('create.whoCanJoin')}</SectionLabel>
          <OptionList options={ACCESS.map((a) => ({ value: a, label: t(`access.${a}.title`), sub: t(`access.${a}.sub`) }))} value={access} onChange={setAccess} />
        </View>
      </View>
    </Sheet>
  );
}

export default function K6ClubSettings() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = String(rawId ?? '');
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const online = useOnline();
  const meta = useMeta().data;
  const clubQ = useClub(id);
  const club = clubQ.data;
  const role = club?.myRole ?? null;
  const mayModerate = can(role, 'moderate');
  const mayEdit = can(role, 'editClub');
  const mayOwn = can(role, 'transferOrDelete');
  const slow = useSlow(clubQ.isLoading);

  const [sheet, setSheet] = useState<'edit' | 'starters' | 'slow' | 'bans' | 'transfer' | null>(null);
  const [allReports, setAllReports] = useState(false);
  const [muteFor, setMuteFor] = useState<ClubReport | null>(null);
  const [transferTo, setTransferTo] = useState<Member | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [busyReport, setBusyReport] = useState<string | null>(null);

  const reports = useQuery({ queryKey: clubKeys.reports(id), queryFn: () => clubsApi.reports(id), enabled: !!id && mayModerate });
  const bans = useQuery({ queryKey: clubKeys.bans(id), queryFn: () => clubsApi.bans(id), enabled: !!id && mayModerate });
  const candidates = useInfiniteQuery({
    queryKey: clubKeys.members(id, '', ''),
    queryFn: ({ pageParam }) => clubsApi.members(id, { cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: sheet === 'transfer',
  });
  const reportList = reports.data?.items ?? [];
  const banList = bans.data?.items ?? [];

  const patch = useMutation({
    mutationFn: (vars: { patch: ClubPatch; onRejected?: (field: 'name' | 'description', text: string) => void }) => clubsApi.update(id, vars.patch),
    onMutate: (vars) => {
      const before = queryClient.getQueryData<Club>(clubKeys.one(id));
      // Toggles and pickers show at once; text edits wait for the safety check.
      const { name: _n, description: _d, coverUploadId: _c, ...instant } = vars.patch;
      if (before) queryClient.setQueryData<Club>(clubKeys.one(id), { ...before, ...instant });
      return { before };
    },
    onSuccess: (next) => {
      if (next && typeof next === 'object') queryClient.setQueryData(clubKeys.one(id), next);
      void queryClient.invalidateQueries({ queryKey: clubKeys.lists });
      setSheet(null);
      toast(t('settings.saved'), 'success');
    },
    onError: (e, vars, ctx) => {
      if (ctx?.before) queryClient.setQueryData(clubKeys.one(id), ctx.before);
      if (e instanceof ApiError && e.code === 'content_rejected' && vars.onRejected) {
        const reason = typeof e.details.reason === 'string' ? e.details.reason : '';
        const field = e.details.field === 'description' ? 'description' : 'name';
        vars.onRejected(field, field === 'name' ? (reason ? t('create.nameRejectedWhy', { reason }) : t('create.nameRejected')) : reason ? t('create.descRejectedWhy', { reason }) : t('create.descRejected'));
      } else showError(e);
    },
  });
  const act = useMutation({
    mutationFn: ({ report, action }: { report: ClubReport; action: ReportAction }) => clubsApi.actOnReport(id, report.id, action),
    onMutate: ({ report }) => setBusyReport(report.id),
    onSettled: () => setBusyReport(null),
    onSuccess: (_r, { report, action }) => {
      queryClient.setQueryData<Page<ClubReport>>(clubKeys.reports(id), (cur) => (cur ? { ...cur, items: cur.items.filter((x) => x.id !== report.id) } : cur));
      toast(t(`reports.done.${action === 'dismiss' ? 'dismiss' : action === 'delete' ? 'delete' : action === 'ban' ? 'ban' : 'mute'}`), 'success');
      if (action === 'ban') void queryClient.invalidateQueries({ queryKey: clubKeys.bans(id) });
      if (action !== 'dismiss') void queryClient.invalidateQueries({ queryKey: clubKeys.messages(id) });
    },
    onError: (e) => showError(e),
  });
  const unban = useMutation({
    mutationFn: (userId: string) => clubsApi.unban(id, userId),
    onSuccess: (_r, userId) => {
      queryClient.setQueryData<typeof bans.data>(clubKeys.bans(id), (cur) => (cur ? { ...cur, items: cur.items.filter((x) => x.user.id !== userId) } : cur));
      toast(t('settings.unbanned'), 'success');
    },
    onError: (e) => showError(e),
  });
  const transfer = useMutation({
    mutationFn: (member: Member) => clubsApi.transfer(id, member.user.id),
    onSuccess: (_r, member) => {
      setTransferTo(null);
      setSheet(null);
      toast(t('settings.transferred', { name: member.user.nickname }), 'success');
      void queryClient.invalidateQueries({ queryKey: clubKeys.all });
      router.back();
    },
    onError: (e) => showError(e),
  });
  const remove = useMutation({
    mutationFn: () => clubsApi.remove(id, confirmName.trim()),
    onSuccess: () => {
      setDeleting(false);
      toast(t('settings.deleted'), 'success');
      queryClient.removeQueries({ queryKey: clubKeys.one(id) });
      void queryClient.invalidateQueries({ queryKey: clubKeys.lists });
      router.dismissTo('/clubs');
    },
    onError: (e) => showError(e),
  });

  const header = <TopBar back title={t('settings.title')} sub={club?.name} />;
  if (!club)
    return (
      <Screen header={header}>
        {clubQ.isLoading && !slow ? <SkeletonList count={5} height={56} /> : <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void clubQ.refetch()} />}
      </Screen>
    );
  if (!mayModerate)
    return (
      <Screen header={header}>
        <EmptyState icon="lock" title={t('settings.noAccessTitle')} message={t('settings.noAccess')} actionLabel={t('settings.backToClub')} onAction={() => router.back()} />
      </Screen>
    );

  const reasonName = (key: string) => meta?.reportReasons?.find((r) => r.key === key)?.name ?? key.replace(/_/g, ' ');
  const shown = allReports ? reportList : reportList.slice(0, 2);
  const reportCard = (r: ClubReport) => {
    const busy = busyReport === r.id;
    const off = !online || busy;
    return (
      <Card key={r.id} padding={12} style={{ gap: 10 }}>
        <View style={{ borderRadius: 12, backgroundColor: c.surface2, paddingHorizontal: 14, paddingVertical: 10, gap: 3 }}>
          <Text variant="micro" weight="semibold" color="ink2">
            {t(`reports.type.${['message', 'club_message', 'topic', 'comment', 'room', 'profile', 'photo'].includes(r.target.type) ? r.target.type : 'other'}`)}
          </Text>
          <Text size={13} numberOfLines={4} color={r.target.preview ? 'ink' : 'ink2'}>
            {r.target.preview ? `“${r.target.preview}”` : t('reports.noPreview')}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Tag label={reasonName(r.reason)} tone="danger" icon="flag" />
          <Text variant="caption" color="ink2">
            {t('reports.count', { count: r.count })} · {shortAgo(r.lastAt)}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Button label={t('reports.dismiss')} kind="outline" height={36} disabled={off} onPress={() => act.mutate({ report: r, action: 'dismiss' })} />
          <Button label={t('reports.delete')} kind="outline" height={36} disabled={off} onPress={() => act.mutate({ report: r, action: 'delete' })} accessibilityLabel={t('reports.deleteA11y')} />
          <Button label={t('reports.mute')} kind="outline" height={36} disabled={off} onPress={() => setMuteFor(r)} />
          <Button label={t('reports.ban')} kind="dangerSoft" icon="block" height={36} disabled={off} onPress={() => act.mutate({ report: r, action: 'ban' })} accessibilityLabel={t('reports.banA11y')} />
        </View>
      </Card>
    );
  };

  const people = flat(candidates.data).filter((m) => m.role !== 'leader');
  return (
    <Screen scroll header={header} onRefresh={() => { void clubQ.refetch(); void reports.refetch(); void bans.refetch(); }} refreshing={clubQ.isRefetching} contentStyle={{ paddingHorizontal: 16, paddingTop: 8, gap: 22 }}>
      <ListGroup>
        {mayEdit ? <ListRow icon="edit" title={t('settings.edit')} value={t(`access.${club.access}.short`)} onPress={() => setSheet('edit')} /> : null}
        {mayEdit ? <ListRow icon="mic" title={t('settings.starters')} value={t(`starters.short.${club.roomStarters}`)} onPress={() => setSheet('starters')} /> : null}
        {mayEdit ? <ListRow icon="clock" title={t('settings.slowMode')} value={club.slowModeSec > 0 ? t('settings.seconds', { count: club.slowModeSec }) : t('common:off')} onPress={() => setSheet('slow')} /> : null}
        <ListRow icon="speaker" title={t('settings.pauseRooms')} sub={t('settings.pauseRoomsSub')} toggle={club.roomsPaused} disabled={!online || patch.isPending} onToggle={(v) => patch.mutate({ patch: { roomsPaused: v } })} />
        <ListRow icon="block" title={t('settings.banned')} value={bans.isSuccess ? String(banList.length) : undefined} onPress={() => setSheet('bans')} />
      </ListGroup>

      <View>
        <SectionLabel
          right={
            reportList.length > 2 ? (
              <Pressable onPress={() => setAllReports((v) => !v)} hitSlop={12} accessibilityRole="button" accessibilityLabel={allReports ? t('reports.showLess') : t('reports.seeAll')}>
                <Text variant="label" color="primaryText">
                  {allReports ? t('reports.showLess') : t('reports.seeAll')}
                </Text>
              </Pressable>
            ) : undefined
          }>
          {t('reports.title', { count: reportList.length })}
        </SectionLabel>
        <View style={{ gap: 10 }}>
          {reports.isLoading ? (
            <SkeletonList count={2} height={150} style={{ padding: 0 }} />
          ) : reports.isError ? (
            <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void reports.refetch()} style={{ flex: 0, padding: 16 }} />
          ) : reportList.length === 0 ? (
            <Card tone="muted" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Icon name="check" size={22} color={c.goodInk} />
              <View style={{ flex: 1 }}>
                <Text weight="semibold">{t('reports.emptyTitle')}</Text>
                <Text variant="caption" color="ink2">
                  {t('reports.empty')}
                </Text>
              </View>
            </Card>
          ) : (
            shown.map(reportCard)
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6 }}>
            <Icon name="shield" size={16} color={c.ink3} />
            <Text variant="caption" color="ink2" style={{ flex: 1 }}>
              {t('reports.note')}
            </Text>
          </View>
        </View>
      </View>

      {mayOwn ? (
        <ListGroup>
          <ListRow icon="crown" title={t('settings.transfer')} sub={t('settings.transferSub')} onPress={() => setSheet('transfer')} />
          <ListRow icon="trash" title={t('settings.delete')} sub={t('settings.deleteSub')} danger onPress={() => { setConfirmName(''); setDeleting(true); }} />
        </ListGroup>
      ) : null}

      {sheet === 'edit' ? <EditSheet club={club} visible onClose={() => setSheet(null)} saving={patch.isPending} onSave={(p, onRejected) => patch.mutate({ patch: p, onRejected })} /> : null}
      <OptionSheet visible={sheet === 'starters'} onClose={() => setSheet(null)} title={t('settings.starters')} options={STARTERS.map((s) => ({ value: s, label: t(`starters.${s}`) }))} value={club.roomStarters} onChange={(v) => v !== club.roomStarters && patch.mutate({ patch: { roomStarters: v } })} />
      <OptionSheet visible={sheet === 'slow'} onClose={() => setSheet(null)} title={t('settings.slowMode')} options={SLOW_STEPS.map((s) => ({ value: s, label: s === 0 ? t('common:off') : t('settings.slowOption', { count: s }) }))} value={club.slowModeSec} onChange={(v) => v !== club.slowModeSec && patch.mutate({ patch: { slowModeSec: v } })} />

      <Sheet visible={sheet === 'bans'} onClose={() => setSheet(null)} title={t('settings.banned')}>
        {bans.isLoading ? (
          <SkeletonList count={3} height={52} style={{ padding: 0 }} />
        ) : bans.isError ? (
          <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void bans.refetch()} style={{ flex: 0 }} />
        ) : banList.length === 0 ? (
          <EmptyState icon="check" title={t('settings.noBansTitle')} message={t('settings.noBans')} style={{ flex: 0 }} />
        ) : (
          <View style={{ gap: 12 }}>
            {banList.map((b) => (
              <View key={b.user.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }}>
                <Avatar name={b.user.nickname} uri={avatarUri(b.user)} size={40} />
                <View style={{ flex: 1 }}>
                  <Text weight="semibold" numberOfLines={1}>
                    {b.user.nickname}
                  </Text>
                  {b.reason ? (
                    <Text variant="caption" color="ink2" numberOfLines={2}>
                      {b.reason}
                    </Text>
                  ) : null}
                </View>
                <Button label={t('settings.unban')} kind="outline" height={36} disabled={!online || unban.isPending} onPress={() => unban.mutate(b.user.id)} accessibilityLabel={t('settings.unbanA11y', { name: b.user.nickname })} />
              </View>
            ))}
            <Text variant="caption" color="ink2">
              {t('settings.banNote')}
            </Text>
          </View>
        )}
      </Sheet>

      <Sheet visible={sheet === 'transfer' && !transferTo} onClose={() => setSheet(null)} title={t('settings.transfer')}>
        <Text color="ink2" style={{ marginBottom: 12 }}>
          {t('settings.transferPick')}
        </Text>
        {candidates.isLoading ? (
          <SkeletonList count={4} height={52} style={{ padding: 0 }} />
        ) : candidates.isError ? (
          <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void candidates.refetch()} style={{ flex: 0 }} />
        ) : people.length === 0 ? (
          <EmptyState icon="users" title={t('settings.transferEmptyTitle')} message={t('settings.transferEmpty')} style={{ flex: 0 }} />
        ) : (
          <ListGroup>
            {[...people].sort((a, b) => Number(b.role === 'admin') - Number(a.role === 'admin')).map((m) => (
              <ListRow key={m.user.id} title={m.user.nickname} tag={m.role === 'admin' ? t('role.admin') : undefined} tagTone="soft" avatar={{ name: m.user.nickname, uri: avatarUri(m.user), online: m.user.online }} onPress={() => setTransferTo(m)} />
            ))}
          </ListGroup>
        )}
        {candidates.hasNextPage ? <Button label={t('settings.loadMore')} kind="ghost" height={44} full onPress={() => void candidates.fetchNextPage()} loading={candidates.isFetchingNextPage} /> : null}
      </Sheet>
      <Dialog
        visible={!!transferTo}
        onClose={() => setTransferTo(null)}
        title={t('settings.transferTitle', { name: transferTo?.user.nickname ?? '' })}
        message={t('settings.transferMessage')}
        actions={
          <>
            <Button label={t('settings.transferConfirm')} kind="outline" icon="crown" onPress={() => transferTo && transfer.mutate(transferTo)} loading={transfer.isPending} disabled={!online} />
            <Button label={t('common:cancel')} kind="ghost" onPress={() => setTransferTo(null)} />
          </>
        }
      />
      <Dialog
        visible={deleting}
        onClose={() => setDeleting(false)}
        title={t('settings.deleteTitle')}
        message={t('settings.deleteMessage', { name: club.name })}
        actions={
          <>
            <Button label={t('settings.deleteConfirm')} kind="danger" icon="trash" onPress={() => remove.mutate()} loading={remove.isPending} disabled={!online || confirmName.trim() !== club.name.trim()} />
            <Button label={t('common:cancel')} kind="ghost" onPress={() => setDeleting(false)} />
          </>
        }>
        <Field label={t('settings.deleteField')} placeholder={club.name} value={confirmName} onChangeText={setConfirmName} autoCapitalize="none" autoCorrect={false} />
      </Dialog>
      <ActionSheet
        visible={!!muteFor}
        onClose={() => setMuteFor(null)}
        title={t('reports.muteTitle')}
        actions={
          muteFor
            ? (['mute_1h', 'mute_1d', 'mute_7d'] as const).map((a) => ({ key: a, icon: 'micoff' as const, label: t(`reports.${a}`), onPress: () => act.mutate({ report: muteFor, action: a }) }))
            : []
        }
      />
    </Screen>
  );
}

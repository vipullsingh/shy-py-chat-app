// C2 Incoming requests. Spec: docs/screens/C2.md. Design: design/screens/dark/C2-incoming-requests.svg
// A collapsed bar ("3 people want to talk") above the tab bar that opens a tray of request cards.
// Reads useRequests().incoming and useUI().incomingTrayOpen. Mounted once in src/app/_layout.tsx.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { callsApi } from '@/api/calls';
import { ApiError, errorMessage } from '@/api/client';
import { useOnline } from '@/lib/online';
import { useLimit } from '@/state/auth';
import { useCall } from '@/state/call';
import { useRequests, type TalkRequest } from '@/state/requests';
import { toast, useUI } from '@/state/ui';
import { border, useTheme } from '@/theme';
import { Avatar, Button, Card, Icon, IconButton, RatingText, Sheet, Tag, Text } from '@/ui';

import { goConnect } from './callManager';
import { IncomingCallOverlay } from './IncomingCallOverlay';
import { TimeRing, useLanguageNames } from './parts';
import { useCallUI } from './store';
import { useHeldRoom } from '@/features/clubs/heldRoom';

import { BAR_STEP, haptic, secondsLeft, useNow, useOverlayPlace } from './util';
import { useNames } from '@/features/onboarding/useMeta';

export function IncomingRequestsTray() {
  const { t } = useTranslation('calls');
  const names = useNames();
  const { c } = useTheme();
  const place = useOverlayPlace();
  const inRoom = useHeldRoom((x) => !!x.held);
  const online = useOnline();
  const ttl = useLimit('requestTtlSec', 120);
  const incoming = useRequests((s) => s.incoming);
  const outgoingCount = useRequests((s) => s.outgoing.filter((r) => r.status === 'waiting').length);
  const open = useUI((s) => s.incomingTrayOpen);
  const setOpen = useUI((s) => s.setIncomingTrayOpen);
  const inCall = useCall((s) => !!s.current);
  const joining = useCallUI((s) => s.phase !== 'idle');
  const busy = inCall || joining;
  const langNames = useLanguageNames();
  const [accepting, setAccepting] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const waiting = incoming.filter((r) => r.status === 'waiting');
  const now = useNow(1000, waiting.length > 0);
  const count = waiting.length;
  const show = place.visible && !busy && count > 0;

  // Requests that run out, and an empty tray, clean themselves up.
  useEffect(() => {
    for (const r of useRequests.getState().incoming) {
      if (Date.parse(r.expiresAt) + 1500 < now) useRequests.getState().removeIncoming(r.id);
    }
  }, [now]);
  useEffect(() => {
    if (open && !show) setOpen(false);
  }, [open, show, setOpen]);

  const accept = async (r: TalkRequest) => {
    if (accepting) return;
    setAccepting(r.id);
    try {
      const join = await callsApi.acceptRequest(r.id);
      haptic('success');
      // Accepting one tells the others this user is busy (PRD C2): the server closes them.
      useRequests.getState().setIncoming([]);
      setOpen(false);
      goConnect(join.call.id, join);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      if (code === 'request_closed' || code === 'not_found' || code === 'conflict') {
        useRequests.getState().removeIncoming(r.id);
        toast(t('incoming.closed', { name: r.person.nickname }));
      } else if (code === 'already_in_call') toast(t('incoming.alreadyInCall'));
      else if (code === 'restricted') toast(t('request.error.restrictedMessage'), 'error');
      else toast(e instanceof ApiError && e.isNetwork ? t('common:error.network') : errorMessage(e, t('common:error.generic')), 'error');
    } finally {
      setAccepting(null);
    }
  };

  const skip = (r: TalkRequest) => {
    useRequests.getState().removeIncoming(r.id);
    void callsApi.skipRequest(r.id).catch(() => {});
  };

  const title = count === 1 ? t('incoming.titleOne', { name: waiting[0]?.person.nickname }) : t('incoming.title', { count });
  const first = waiting[0];

  return (
    <>
      {show && !open && first ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, bottom: place.bottom + (outgoingCount + (inRoom ? 1 : 0)) * BAR_STEP, zIndex: 21 }}>
          <Pressable
            onPress={() => setOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={title}
            accessibilityHint={t('incoming.openHint')}
            style={({ pressed }) => ({ minHeight: BAR_STEP - 8, borderRadius: 20, backgroundColor: c.goodSoft, borderWidth: border.thin, borderColor: c.good, paddingHorizontal: 10, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.85 : 1 })}>
            <View style={{ flexDirection: 'row' }}>
              {waiting.slice(0, 3).map((r, i) => (
                <Avatar key={r.id} name={r.person.nickname} uri={r.person.avatarUrl} size={34} style={{ marginLeft: i ? -12 : 0 }} />
              ))}
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="label" size={14} weight="bold" numberOfLines={2}>
                {title}
              </Text>
              <Text variant="caption" weight="semibold" color="goodInk" numberOfLines={1}>
                {t('incoming.tapToSee')}
              </Text>
            </View>
            <TimeRing secondsLeft={secondsLeft(first.expiresAt, now)} total={ttl} size={40} label={t('outgoing.timeLeft', { count: Math.ceil(secondsLeft(first.expiresAt, now)) })} />
            <Icon name="chev" size={18} color="ink2" />
          </Pressable>
        </View>
      ) : null}

      <Sheet visible={open && show} onClose={() => setOpen(false)} title={title} maxHeight={0.82} contentStyle={{ paddingHorizontal: 16, gap: 10 }}>
        <Text variant="caption" color="ink2" align="right">
          {t('incoming.order')}
        </Text>
        {waiting.map((r) => {
          const p = r.person;
          const left = secondsLeft(r.expiresAt, now);
          const meta = [names.state(p.state), langNames(p.languages)].filter(Boolean).join(' · ');
          return (
            <Card key={r.id} padding={14} style={{ backgroundColor: c.bg, gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('incoming.profileA11y', { name: p.nickname })}
                  onPress={() => {
                    setOpen(false); // the bar stays, and the timer keeps running
                    router.push(`/user/${p.id}`);
                  }}>
                  <Avatar name={p.nickname} uri={p.avatarUrl} size={44} />
                </Pressable>
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>
                      {p.nickname}
                    </Text>
                    {p.isFave ? <Tag label={t('incoming.fave')} tone="good" icon="heart" /> : null}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <RatingText value={p.rating} />
                    {meta ? (
                      <Text variant="caption" color="ink2" style={{ flexShrink: 1 }}>
                        · {meta}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <TimeRing secondsLeft={left} total={ttl} label={t('outgoing.timeLeft', { count: Math.ceil(left) })} />
              </View>
              {r.note ? (
                <Text size={14} color="ink2">
                  “{r.note}”
                </Text>
              ) : null}
              {r.topicText ? (
                <Text variant="caption" color="ink3" numberOfLines={2}>
                  {t('incoming.aboutTopic', { topic: r.topicText })}
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Button label={t('common:accept')} icon="check" height={44} full={false} loading={accepting === r.id} disabled={!online || (!!accepting && accepting !== r.id)} onPress={() => accept(r)} accessibilityLabel={t('incoming.acceptA11y', { name: p.nickname })} style={{ flex: 1.6 }} />
                <Button label={t('common:skip')} kind="outline" height={44} full={false} disabled={accepting === r.id} onPress={() => skip(r)} accessibilityLabel={t('incoming.skipA11y', { name: p.nickname })} style={{ flex: 1 }} />
                <IconButton icon="more" label={t('incoming.moreA11y', { name: p.nickname })} color={c.ink2} onPress={() => setMenuFor(menuFor === r.id ? null : r.id)} />
              </View>
              {menuFor === r.id ? (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button
                    label={t('common:report')}
                    icon="flag"
                    kind="dangerSoft"
                    height={44}
                    full={false}
                    style={{ flex: 1 }}
                    onPress={() => {
                      setOpen(false);
                      useUI.getState().openReport({ type: 'profile', id: p.id, userId: p.id, nickname: p.nickname });
                    }}
                  />
                  <Button
                    label={t('common:block')}
                    icon="block"
                    kind="dangerSoft"
                    height={44}
                    full={false}
                    style={{ flex: 1 }}
                    onPress={() => {
                      setOpen(false);
                      useUI.getState().openBlock({ userId: p.id, nickname: p.nickname, onBlocked: () => useRequests.getState().removeIncoming(r.id) });
                    }}
                  />
                </View>
              ) : null}
            </Card>
          );
        })}
      </Sheet>

      <IncomingCallOverlay />
    </>
  );
}

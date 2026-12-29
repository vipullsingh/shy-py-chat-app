// H7 Carousel. Spec: docs/screens/H7.md. Design: design/screens/light/H7-*.svg
// One person at a time from the people who are available right now. Swipe left or Skip for the
// next card, swipe right or Let's talk to send a request (C1), Undo (Plus) to bring one back.
// Every swipe has a matching button.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { ApiError } from '@/api/client';
import { carouselApi, type CarouselCard, type CarouselDeck } from '@/api/carousel';
import { clockTime, openTalk, showActionError, useIsPlusMember } from '@/features/home/helpers';
import { UserAvatar } from '@/features/home/UserAvatar';
import { useSlow } from '@/features/home/useSlow';
import { languageName, useMeta, useNames } from '@/features/onboarding/useMeta';
import { useTabBarSpace } from '@/lib/layout';
import { useOnline } from '@/lib/online';
import { useAuth, useConfig, useLimit } from '@/state/auth';
import { queryClient } from '@/state/query';
import { useRequests } from '@/state/requests';
import { useUI } from '@/state/ui';
import { avatarColors, border, useTheme } from '@/theme';
import { Button, Chip, EmptyState, ErrorRetry, Icon, IconButton, ListRow, RatingText, Screen, SectionLabel, Sheet, Skeleton, Tag, Text, Toggle } from '@/ui';

const SWIPE_DISTANCE = 110;
const FLY_MS = 180;
const DECK_KEY = ['carousel'] as const;

function PersonCard({ card, onMenu }: { card: CarouselCard; onMenu?: () => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('home');
  const names = useNames();
  const meta = useMeta();
  const [bg] = avatarColors(card.nickname);
  return (
    <View style={{ flex: 1, borderRadius: 28, backgroundColor: c.surface, borderWidth: border.hairline, borderColor: c.line, overflow: 'hidden' }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 8, paddingBottom: 16 }}>
        <View style={{ height: 168, borderRadius: 22, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
          <UserAvatar user={card} size={112} online={card.online} ring={card.available ? c.good : undefined} />
          {onMenu ? <IconButton icon="more" label={t('carousel.more', { name: card.nickname })} onPress={onMenu} color={c.shadow} style={{ position: 'absolute', top: 4, right: 4 }} /> : null}
        </View>
        <View style={{ paddingHorizontal: 12, paddingTop: 14, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Text variant="title" style={{ flexShrink: 1 }}>
              {card.age ? t('carousel.nameAge', { name: card.nickname, age: card.age }) : card.nickname}
            </Text>
            <RatingText value={card.rating} size={14} />
            {card.plus ? <Tag label={t('common:plus')} tone="gold" icon="crown" style={{ alignSelf: 'center' }} /> : null}
          </View>
          {card.state ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="pin" size={16} color={c.ink2} />
              <Text variant="label" weight="regular" color="ink2">
                {names.state(card.state)}
              </Text>
            </View>
          ) : null}
          {card.languages.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {card.languages.map((l) => (
                <Chip key={l.code} tone="muted" height={28} label={`${languageName(meta.data, l.code)} · ${t(`carousel.levels.${l.level}`)}`} />
              ))}
            </View>
          ) : null}
          {card.sharedInterests.length ? (
            <View>
              <SectionLabel style={{ marginHorizontal: 0, marginTop: 4 }}>{t('carousel.shared', { count: card.sharedInterests.length })}</SectionLabel>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {card.sharedInterests.map((i) => (
                  <Chip key={i} tone="soft" height={28} label={i} />
                ))}
              </View>
            </View>
          ) : null}
          {card.topic ? (
            <View style={{ borderRadius: 16, backgroundColor: c.surface2, padding: 14, marginTop: 4 }}>
              <SectionLabel style={{ marginHorizontal: 0, marginBottom: 4 }}>{t('carousel.talkingAbout')}</SectionLabel>
              <Text size={14}>{card.topic.text}</Text>
            </View>
          ) : card.bio ? (
            <Text color="ink2">{card.bio}</Text>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

/** The top card: follows the finger, flies out on a left swipe, springs back on a right swipe. */
function SwipeCard({ card, leaving, onSkip, onTalk, onOpen, onMenu }: { card: CarouselCard; /** Set by the Skip button to play the same exit as a swipe. */ leaving: boolean; onSkip: () => void; onTalk: () => void; onOpen: () => void; onMenu: () => void }) {
  const { t } = useTranslation('home');
  const x = useSharedValue(0);
  const [done, setDone] = useState(false);

  const flyOut = () => {
    if (done) return;
    setDone(true);
    x.set(withTiming(-520, { duration: FLY_MS }));
    setTimeout(onSkip, FLY_MS);
  };
  // The Skip button plays the same exit as a swipe.
  useEffect(() => {
    if (!leaving) return;
    x.set(withTiming(-520, { duration: FLY_MS }));
    const timer = setTimeout(onSkip, FLY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);

  const pan = usePanGesture({
    runOnJS: true,
    enabled: !done && !leaving,
    activeOffsetX: [-14, 14],
    failOffsetY: [-18, 18],
    onUpdate: (e) => {
      x.set(e.translationX);
    },
    onDeactivate: (e) => {
      if (e.canceled) x.set(withSpring(0));
      else if (e.translationX < -SWIPE_DISTANCE || e.velocityX < -900) flyOut();
      else if (e.translationX > SWIPE_DISTANCE || e.velocityX > 900) {
        x.set(withSpring(0));
        onTalk();
      } else x.set(withSpring(0));
    },
  });

  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { rotate: `${interpolate(x.get(), [-300, 0, 300], [-9, 0, 9])}deg` }] }));
  const skipHint = useAnimatedStyle(() => ({ opacity: interpolate(x.get(), [-SWIPE_DISTANCE, -20, 0], [1, 0, 0], 'clamp') }));
  const talkHint = useAnimatedStyle(() => ({ opacity: interpolate(x.get(), [0, 20, SWIPE_DISTANCE], [0, 0, 1], 'clamp') }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[{ flex: 1 }, style]}>
        <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={t('carousel.openProfile', { name: card.nickname })} accessibilityHint={t('carousel.swipeHint')} style={{ flex: 1 }}>
          <PersonCard card={card} onMenu={onMenu} />
        </Pressable>
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 20, right: 20, transform: [{ rotate: '6deg' }] }, skipHint]}>
          <Tag label={t('carousel.skip')} tone="muted" icon="close" />
        </Animated.View>
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 20, left: 20, transform: [{ rotate: '-6deg' }] }, talkHint]}>
          <Tag label={t('carousel.talk')} tone="primary" icon="mic" />
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

export default function H7Carousel() {
  const tabSpace = useTabBarSpace();
  const { c } = useTheme();
  const { t } = useTranslation('home');
  const online = useOnline();
  const plus = useIsPlusMember();
  const config = useConfig();
  const cardsPerDay = useLimit('freeCarouselCards', 50);
  const requestsPerDay = useLimit('freeCarouselRequests', 10);
  const moneyOn = config.features?.money !== false;
  const available = useAuth((s) => s.bootstrap?.me?.availableToTalk === true);
  const outgoing = useRequests((s) => s.outgoing);

  const [switching, setSwitching] = useState(false);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<CarouselCard | null>(null);
  const [undoing, setUndoing] = useState(false);

  const deck = useQuery({ queryKey: DECK_KEY, queryFn: carouselApi.deck, enabled: available, staleTime: 0, gcTime: 0 });
  const slow = useSlow(deck.isLoading);
  const cards = deck.data?.cards ?? [];
  const top = cards[0];
  const next = cards[1];
  const remainingCards = deck.data?.remainingCards ?? null;
  const remainingRequests = deck.data?.remainingRequests ?? null;
  const switchedOffByServer = deck.error instanceof ApiError && deck.error.code === 'switch_off';
  const cardsLimit = !plus && ((remainingCards !== null && remainingCards <= 0) || (deck.error instanceof ApiError && deck.error.code === 'limit_reached'));

  const setAvailable = async (on: boolean) => {
    if (switching) return;
    setSwitching(true);
    useAuth.getState().patchMe({ availableToTalk: on });
    try {
      const res = await carouselApi.setAvailability(on);
      useAuth.getState().patchMe({ availableToTalk: res.available });
      if (!res.available) queryClient.removeQueries({ queryKey: DECK_KEY });
    } catch (e) {
      useAuth.getState().patchMe({ availableToTalk: !on });
      showActionError(e);
    } finally {
      setSwitching(false);
    }
  };

  // The switch turns itself off after 30 minutes without activity: reflect what the server says.
  useEffect(() => {
    if (!switchedOffByServer) return;
    useAuth.getState().patchMe({ availableToTalk: false });
    queryClient.removeQueries({ queryKey: DECK_KEY });
    useUI.getState().toast(t('carousel.autoOff'), 'info');
  }, [switchedOffByServer, t]);

  const drop = (userId: string, countCard: boolean) => {
    queryClient.setQueryData<CarouselDeck>(DECK_KEY, (d) => (d ? { ...d, cards: d.cards.filter((x) => x.id !== userId), remainingCards: countCard && d.remainingCards !== null ? Math.max(0, d.remainingCards - 1) : d.remainingCards } : d));
    // Ask for more people when the stack runs out.
    const left = queryClient.getQueryData<CarouselDeck>(DECK_KEY);
    if (left && left.cards.length === 0 && (left.remainingCards === null || left.remainingCards > 0)) void deck.refetch();
  };

  const skip = (card: CarouselCard) => {
    setLeavingId(null);
    drop(card.id, true);
    carouselApi.skip(card.id).catch((e) => {
      if (e instanceof ApiError && e.code === 'limit_reached') void deck.refetch();
      else if (e instanceof ApiError && e.code === 'switch_off') void deck.refetch();
    });
  };

  const talk = (card: CarouselCard) => {
    if (!plus && remainingRequests !== null && remainingRequests <= 0) {
      const time = clockTime(deck.data?.resetsAt);
      useUI.getState().toast(time ? t('carousel.requestsLimitAt', { time }) : t('carousel.requestsLimit'), 'info', moneyOn ? { label: t('errors.seePlus'), onPress: () => router.push('/plus') } : undefined);
      return;
    }
    openTalk(card, card.topic, 'carousel');
  };

  // Once the request to the top person is on its way, move on to the next card.
  const sentToTop = !!top && outgoing.some((r) => r.person.id === top.id && r.status === 'waiting');
  useEffect(() => {
    if (!sentToTop || !top) return;
    queryClient.setQueryData<CarouselDeck>(DECK_KEY, (d) => (d ? { ...d, remainingRequests: d.remainingRequests !== null ? Math.max(0, d.remainingRequests - 1) : null } : d));
    drop(top.id, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentToTop, top?.id]);

  const undo = async () => {
    if (!plus) return router.push('/plus');
    if (undoing) return;
    setUndoing(true);
    try {
      const res = await carouselApi.undo();
      queryClient.setQueryData<CarouselDeck>(DECK_KEY, (d) => (d ? { ...d, cards: [res.card, ...d.cards.filter((x) => x.id !== res.card.id)] } : d));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'nothing_to_undo') useUI.getState().toast(t('carousel.nothingToUndo'), 'info');
      else showActionError(e);
    } finally {
      setUndoing(false);
    }
  };

  const counts =
    !plus && available && (remainingCards !== null || remainingRequests !== null)
      ? [remainingCards !== null ? t('carousel.cardsLeft', { left: remainingCards, total: cardsPerDay }) : null, remainingRequests !== null ? t('carousel.requestsLeft', { left: remainingRequests, total: requestsPerDay }) : null].filter(Boolean).join(' · ')
      : null;

  const header = (
    <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
        <Text variant="display" size={26} style={{ flex: 1 }} accessibilityRole="header" numberOfLines={1}>
          {t('carousel.title')}
        </Text>
        <Pressable onPress={() => void setAvailable(!available)} disabled={!online || switching} accessibilityRole="switch" accessibilityLabel={t('carousel.available')} accessibilityState={{ checked: available, disabled: !online || switching }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, flexShrink: 1 }}>
          <Text variant="label" color={available ? 'goodInk' : 'ink2'} style={{ flexShrink: 1 }} align="right">
            {t('carousel.available')}
          </Text>
          <View pointerEvents="none">
            <Toggle value={available} disabled={!online || switching} />
          </View>
        </Pressable>
      </View>
      {counts ? (
        <Text variant="caption" color="ink2">
          {counts}
        </Text>
      ) : null}
    </View>
  );

  let body;
  if (!available)
    body = (
      <EmptyState icon="cards" title={t('carousel.off.title')} message={t('carousel.off.body')} actionLabel={online ? t('carousel.off.action') : undefined} onAction={() => void setAvailable(true)}>
        <Text variant="caption" color="ink3" align="center">
          {t('carousel.off.note')}
        </Text>
      </EmptyState>
    );
  else if (cardsLimit)
    body = (
      <EmptyState icon="clock" title={t('carousel.limit.title')} message={deck.data?.resetsAt ? t('carousel.limit.bodyAt', { count: cardsPerDay, time: clockTime(deck.data.resetsAt) }) : t('carousel.limit.body', { count: cardsPerDay })} actionLabel={moneyOn ? t('carousel.limit.action') : undefined} onAction={() => router.push('/plus')} />
    );
  else if (deck.isLoading && !slow)
    body = (
      <View style={{ flex: 1, paddingHorizontal: 16, paddingBottom: 16, gap: 16 }}>
        <Skeleton height={300} radius={28} style={{ flex: 1 }} />
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <Skeleton width={60} height={60} radius={30} />
          <Skeleton width={48} height={48} radius={24} />
          <Skeleton height={60} radius={30} style={{ flex: 1 }} />
        </View>
      </View>
    );
  else if ((deck.isError && !switchedOffByServer) || slow) body = <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void deck.refetch()} />;
  else if (!top)
    body = deck.isFetching ? (
      <View style={{ flex: 1, paddingHorizontal: 16, paddingBottom: 16 }}>
        <Skeleton height={300} radius={28} style={{ flex: 1 }} />
      </View>
    ) : (
      <EmptyState icon="cards" title={t('carousel.empty.title')} message={t('carousel.empty.body')} actionLabel={t('carousel.empty.post')} onAction={() => router.push('/topic/new')}>
        <Button kind="ghost" height={44} full={false} label={t('carousel.empty.again')} disabled={!online} onPress={() => void deck.refetch()} style={{ alignSelf: 'center' }} />
      </EmptyState>
    );
  else
    body = (
      <View style={{ flex: 1, paddingHorizontal: 16, paddingBottom: 14 }}>
        <View style={{ flex: 1 }}>
          {/* The next card waits underneath, slightly smaller. */}
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: 0, bottom: 8, left: 14, right: 14, borderRadius: 28, backgroundColor: c.surface2, borderWidth: border.hairline, borderColor: c.line, overflow: 'hidden', opacity: next ? 1 : 0 }}>
            {next ? <PersonCard card={next} /> : null}
          </View>
          <View style={{ flex: 1, marginTop: 8 }}>
            <SwipeCard key={top.id} card={top} leaving={leavingId === top.id} onSkip={() => skip(top)} onTalk={() => talk(top)} onOpen={() => router.push(`/user/${top.id}`)} onMenu={() => setMenuFor(top)} />
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingTop: 14 }}>
          <View style={{ alignItems: 'center', gap: 4 }}>
            <IconButton icon="close" size={26} label={t('carousel.skipA11y', { name: top.nickname })} onPress={() => setLeavingId(top.id)} disabled={!online || leavingId === top.id} bg={c.surface} color={c.ink2} style={{ width: 60, height: 60, borderRadius: 30, borderWidth: border.thin, borderColor: c.line }} />
            <Text variant="caption" weight="medium" color="ink2">
              {t('carousel.skip')}
            </Text>
          </View>
          <View style={{ alignItems: 'center', gap: 4 }}>
            <IconButton icon="undo" size={22} label={plus ? t('carousel.undo') : t('carousel.undoPlus')} onPress={() => void undo()} disabled={!online || undoing} bg={c.surface} color={c.ink2} style={{ width: 48, height: 48, borderRadius: 24, borderWidth: border.thin, borderColor: c.line, marginTop: 6 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text variant="caption" weight="medium" color="ink2">
                {t('carousel.undo')}
              </Text>
              {!plus ? <Tag label={t('common:plus')} tone="gold" /> : null}
            </View>
          </View>
          <Button icon="mic" label={t('carousel.talk')} height={60} disabled={!online} accessibilityLabel={t('carousel.talkA11y', { name: top.nickname })} onPress={() => talk(top)} style={{ flex: 1 }} />
        </View>
      </View>
    );

  return (
    <Screen edges={['top']} header={header} keyboard={false}>
      <View style={{ flex: 1, paddingBottom: tabSpace }}>{body}</View>
      <Sheet visible={!!menuFor} onClose={() => setMenuFor(null)} title={menuFor?.nickname}>
        {menuFor ? (
          <>
            <ListRow
              icon="user"
              title={t('carousel.viewProfile')}
              onPress={() => {
                const id = menuFor.id;
                setMenuFor(null);
                router.push(`/user/${id}`);
              }}
            />
            <ListRow
              icon="flag"
              title={t('carousel.report')}
              chevron={false}
              onPress={() => {
                const who = menuFor;
                setMenuFor(null);
                useUI.getState().openReport({ type: 'profile', id: who.id, userId: who.id, nickname: who.nickname });
              }}
            />
            <ListRow
              icon="block"
              danger
              title={t('card.block', { name: menuFor.nickname })}
              chevron={false}
              onPress={() => {
                const who = menuFor;
                setMenuFor(null);
                useUI.getState().openBlock({ userId: who.id, nickname: who.nickname, onBlocked: () => drop(who.id, false) });
              }}
            />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

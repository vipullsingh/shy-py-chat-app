// When a live room is about to close by itself (K4): no moderator is left, no microphone has been on
// for `roomIdleSec`, or the room has been open for `roomMaxSec`. The server decides and sends
// `closesAt` / `closeReason` with the room; this only shows the countdown near the end.
import type { TFunction } from 'i18next';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Room } from '@/api/models';
import { mmss, useNow } from '@/features/chats/format';
import { useLimit } from '@/state';
import { useTheme } from '@/theme';
import { Icon, Text } from '@/ui';

export type RoomCloseReason = NonNullable<Room['closeReason']>;
export type Closing = { reason: RoomCloseReason; seconds: number };

/** "1 hour", "12 hours", "5 minutes": a limit in seconds, in words. */
export function durationText(t: TFunction<'clubs'>, seconds: number): string {
  return seconds >= 3600 && seconds % 3600 === 0 ? t('room.durationHours', { count: seconds / 3600 }) : t('room.durationMinutes', { count: Math.max(1, Math.ceil(seconds / 60)) });
}

/**
 * The countdown to show, or null while the close is still far away. The no-moderator countdown always
 * shows; the others only in the last `roomCloseWarnSec`. Ticks once a second only while it shows.
 */
export function useClosing(closesAt: string | null | undefined, reason: Room['closeReason'] | undefined): Closing | null {
  const warnSec = useLimit('roomCloseWarnSec', 300);
  const at = closesAt && reason ? Date.parse(closesAt) : NaN;
  const known = Number.isFinite(at);
  const coarse = useNow(15000, known);
  const near = known && (reason === 'no_moderator' || at - coarse <= (warnSec + 15) * 1000);
  const fine = useNow(1000, near);
  if (!known || !reason || !near) return null;
  const seconds = Math.ceil((at - Math.max(coarse, fine)) / 1000);
  if (reason !== 'no_moderator' && seconds > warnSec) return null;
  return { reason, seconds: Math.max(0, seconds) };
}

/** The banner in the room. `onDue` runs shortly after the countdown reaches zero, to ask the server what happened. */
export function RoomClosingBanner({ closesAt, reason, onDue }: { closesAt: string | null | undefined; reason: Room['closeReason'] | undefined; onDue: () => void }) {
  const { t } = useTranslation('clubs');
  const { c } = useTheme();
  const maxSec = useLimit('roomMaxSec', 43200);
  const closing = useClosing(closesAt, reason);
  const due = closing?.seconds === 0;
  useEffect(() => {
    if (!due) return;
    const timer = setTimeout(onDue, 1500);
    return () => clearTimeout(timer);
    // Once per countdown, whatever onDue closes over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due, closesAt]);
  if (!closing) return null;
  const time = mmss(closing.seconds);
  const text =
    closing.reason === 'inactive' ? t('room.closingInactive', { time }) : closing.reason === 'max_duration' ? t('room.closingMax', { time, duration: durationText(t, maxSec) }) : t('room.ending', { time });
  return (
    <View accessibilityRole="alert" style={{ marginHorizontal: 16, marginBottom: 6, borderRadius: 16, backgroundColor: c.dangerSoft, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Icon name="clock" size={20} color={c.dangerInk} />
      <Text variant="label" style={{ flex: 1, color: c.dangerInk }}>
        {text}
      </Text>
    </View>
  );
}

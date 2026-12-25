// The built-in sticker set. Stickers are drawn from the ShyPy icon set, so they follow the theme
// and need no image downloads. The id travels as `stickerId` and comes back in the message text.
import type { IconName } from '@/ui';

export type StickerTone = 'primary' | 'good' | 'accent';
export type Sticker = { id: string; icon: IconName; tone: StickerTone };

export const STICKERS: readonly Sticker[] = [
  { id: 'heart', icon: 'heart', tone: 'primary' },
  { id: 'smile', icon: 'smile', tone: 'accent' },
  { id: 'sparkle', icon: 'sparkle', tone: 'accent' },
  { id: 'chai', icon: 'cup', tone: 'accent' },
  { id: 'music', icon: 'music', tone: 'good' },
  { id: 'wave', icon: 'hand', tone: 'primary' },
  { id: 'star', icon: 'star', tone: 'accent' },
  { id: 'bolt', icon: 'bolt', tone: 'good' },
  { id: 'crown', icon: 'crown', tone: 'accent' },
  { id: 'gift', icon: 'gift', tone: 'primary' },
  { id: 'moon', icon: 'moon', tone: 'good' },
  { id: 'mic', icon: 'mic', tone: 'primary' },
];

export const findSticker = (id: string | null | undefined): Sticker => STICKERS.find((s) => s.id === id) ?? STICKERS[0];

/** Reactions are sent and stored as emoji text (contract: `{emoji}`). */
export const REACTIONS = ['❤️', '😂', '👍', '🔥', '😮', '🙏'] as const;

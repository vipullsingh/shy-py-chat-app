// H7 Carousel. Contract: docs/api.md "Topics, feed, search, carousel".
import { api } from './client';
import type { UserProfile } from './models';

export type CarouselCard = UserProfile & { topic: { id: string; text: string } | null };
export type CarouselDeck = { cards: CarouselCard[]; remainingCards: number | null; remainingRequests: number | null; resetsAt: string | null };

export const carouselApi = {
  /** Needs the availability switch on, otherwise 409 `switch_off`. */
  deck: () => api.get<CarouselDeck>('/carousel'),
  skip: (userId: string) => api.post<void>('/carousel/skip', { userId }),
  /** Plus only: brings back the last skipped card. */
  undo: () => api.post<{ card: CarouselCard }>('/carousel/undo'),
  /** The "Available to talk" switch. Turns itself off after 30 minutes idle. */
  setAvailability: (available: boolean) => api.put<{ available: boolean; expiresAt: string | null }>('/me/availability', { available }),
};

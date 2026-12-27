// Money endpoints (S1–S3). Contract: docs/api.md "Money".
import { api, type Page } from './client';
import type { CoinEntry, Gift, Me } from './models';

export type Plan = Me['plan'];
export type PlusPlan = { productId: string; months: number; inr: number; perMonthInr: number; best: boolean };
export type PlusBenefit = { key: string; free: string; plus: string };
export type PlusInfo = { plan: Plan; plans: PlusPlan[]; benefits: PlusBenefit[] };

export type CoinPack = { productId: string; coins: number; inr: number };
export type CoinStore = { balance: number; packs: CoinPack[]; monthlyLimit: number | null; spentThisMonth: number; paused: boolean };

export type GiftPicker = { gifts: Gift[]; wishlist: string[]; balance: number; receiverAccepts: boolean };
export type GiftContext = { type: 'call' | 'room' | 'chat' | 'topic' | 'profile' | 'club'; id: string };
export type ReceivedGift = { id: string; giftId: string; from: { id: string; nickname: string } | null; note: string; createdAt: string };
export type GiftEvent = { id?: string; giftId: string; from: { id: string; nickname: string }; toUserId: string; note: string };

export type StorePlatform = 'ios' | 'android' | 'dev';

const idem = (key: string) => ({ headers: { 'Idempotency-Key': key } });

export const moneyApi = {
  plus: () => api.get<PlusInfo>('/plus'),
  verifyPlus: (input: { platform: StorePlatform; productId: string; receipt: string }, key: string) => api.post<{ plan: Plan }>('/plus/verify', input, idem(key)),
  restorePlus: (input: { platform: StorePlatform; receipts: string[] }) => api.post<{ plan: Plan }>('/plus/restore', input),

  coins: () => api.get<CoinStore>('/coins'),
  verifyCoins: (input: { platform: StorePlatform; productId: string; receipt: string }, key: string) => api.post<{ balance: number }>('/coins/verify', input, idem(key)),
  coinHistory: (cursor?: string | null) => api.get<Page<CoinEntry>>('/coins/history', { cursor }),
  setCoinLimit: (monthlyLimit: number | null) => api.put<{ monthlyLimit: number | null } | void>('/coins/limit', { monthlyLimit }),

  gifts: (forUserId?: string) => api.get<GiftPicker>('/gifts', { for: forUserId }),
  sendGift: (input: { toUserId: string; giftId: string; note?: string; context: GiftContext; confirmLarge?: boolean }, key: string) => api.post<{ balance: number }>('/gifts/send', input, idem(key)),
  receivedGift: (id: string) => api.get<ReceivedGift>(`/gifts/received/${id}`),
  hideGift: (giftId: string) => api.delete<void>(`/me/gifts/${giftId}`),
};

// The ONE module through which the app buys anything (S1 ShyPy Plus, S2 coin packs).
//
// THIS BUILD: there is no store SDK yet. `purchase()` and `restore()` call the backend with
// platform "dev", which a server running with ENV=dev accepts without a store receipt. Against any
// other server the call fails and the screens show the server's error text.
//
// PLUGGING IN THE REAL STORES (react-native-iap), later and only here:
//   1. `npx @expo/agent-cli install react-native-iap` and make a development build.
//   2. In `purchase()`: `requestPurchase({ sku: productId })` (subscriptions: `requestSubscription`),
//      map a user cancel to `{ status: 'cancelled' }` and a deferred / "ask to buy" purchase to
//      `{ status: 'pending' }`, then send the receipt (iOS transaction receipt / Android purchase token)
//      to `/plus/verify` or `/coins/verify` with platform "ios" | "android" exactly as below, and call
//      `finishTransaction` only after the server has answered.
//   3. In `restore()`: `getAvailablePurchases()` and pass the receipts to `/plus/restore`.
//   4. Read localised prices with `getProducts` / `getSubscriptions` and show them instead of the
//      INR prices from the server (PRD S1: prices come from the store in local currency).
// Nothing outside this file knows which platform or SDK is used.
import { moneyApi, type Plan, type StorePlatform } from '@/api/money';
import { ApiError } from '@/api/client';
import { newIdempotencyKey, qk } from '@/features/profile/shared';
import { useAuth } from '@/state/auth';
import { queryClient } from '@/state/query';

const PLATFORM: StorePlatform = 'dev';

export type PurchaseKind = 'plus' | 'coins';
export type PurchaseResult =
  | { status: 'success'; kind: 'plus'; plan: Plan }
  | { status: 'success'; kind: 'coins'; balance: number }
  /** The buyer closed the store sheet. Nothing was charged. */
  | { status: 'cancelled' }
  /** The store accepted the order but has not charged yet (for example "ask to buy"). */
  | { status: 'pending' };

// One Idempotency-Key per purchase attempt: a retry after a lost answer must not charge or grant twice.
const pendingKeys = new Map<string, string>();

function kindOf(productId: string): PurchaseKind {
  const config = useAuth.getState().bootstrap?.config as { plusPlans?: { productId: string }[]; coinPacks?: { productId: string }[] } | undefined;
  if (config?.coinPacks?.some((p) => p.productId === productId)) return 'coins';
  if (config?.plusPlans?.some((p) => p.productId === productId)) return 'plus';
  return /coin/i.test(productId) ? 'coins' : 'plus';
}

/** Coins changed (purchase, gift, refund, live `coins.updated`): keep every cached balance in step. */
export function applyBalance(balance: number): void {
  queryClient.setQueryData(qk.coins, (old: { balance: number; paused: boolean } | undefined) => (old ? { ...old, balance, paused: balance < 0 } : old));
  queryClient.setQueryData(qk.me, (old: { coins: number } | undefined) => (old ? { ...old, coins: balance } : old));
  useAuth.getState().patchMe({ coins: balance });
}

/** The plan changed: refresh everything that depends on being a Plus member. */
export async function applyPlan(plan: Plan): Promise<void> {
  queryClient.setQueryData(qk.plus, (old: { plan: Plan } | undefined) => (old ? { ...old, plan } : old));
  useAuth.getState().patchMe({ plan } as never);
  await Promise.all([useAuth.getState().refreshBootstrap(), queryClient.invalidateQueries({ queryKey: qk.me }), queryClient.invalidateQueries({ queryKey: qk.visitors }), queryClient.invalidateQueries({ queryKey: qk.coins })]);
}

/**
 * Buy a product (a Plus plan or a coin pack). Resolves with the verified result; throws an ApiError when
 * the purchase failed. The server verifies every purchase before anything is granted.
 */
export async function purchase(productId: string, kind: PurchaseKind = kindOf(productId)): Promise<PurchaseResult> {
  const key = pendingKeys.get(productId) ?? newIdempotencyKey();
  pendingKeys.set(productId, key);
  // A real store SDK returns the receipt here. The dev platform needs none.
  const input = { platform: PLATFORM, productId, receipt: `dev-${key}` };
  try {
    if (kind === 'coins') {
      const { balance } = await moneyApi.verifyCoins(input, key);
      pendingKeys.delete(productId);
      applyBalance(balance);
      void queryClient.invalidateQueries({ queryKey: qk.coinHistory });
      return { status: 'success', kind, balance };
    }
    const { plan } = await moneyApi.verifyPlus(input, key);
    pendingKeys.delete(productId);
    await applyPlan(plan);
    return { status: 'success', kind, plan };
  } catch (e) {
    // Keep the key only when the answer was lost, so "Try again" repeats the same purchase.
    if (!(e instanceof ApiError && e.isNetwork)) pendingKeys.delete(productId);
    throw e;
  }
}

/** Restore purchases made on this store account (S1 "Restore purchases"). */
export async function restore(): Promise<Plan> {
  const { plan } = await moneyApi.restorePlus({ platform: PLATFORM, receipts: [] });
  await applyPlan(plan);
  return plan;
}

/** Where the user manages or cancels a subscription. */
export const MANAGE_SUBSCRIPTION_URL = { ios: 'https://apps.apple.com/account/subscriptions', android: 'https://play.google.com/store/account/subscriptions' } as const;

// Global UI state: toasts and the app-wide overlays (talk request, gift, report, block).
// Any screen can open an overlay with useUI.getState().openReport({...}) or the hook.
import { create } from 'zustand';

export type ToastTone = 'info' | 'success' | 'error';
export type Toast = { id: number; message: string; tone: ToastTone; action?: { label: string; onPress: () => void } };

/** Who a talk request goes to (C1). */
export type TalkTarget = { userId: string; nickname: string; avatarUrl?: string | null; rating?: number | null; topicId?: string; topicText?: string; source?: 'feed' | 'topic' | 'carousel' | 'profile' | 'chat' | 'faves' | 'wake' };
/** Who receives a gift, and where it was sent from (S3). */
export type GiftTarget = { userId: string; nickname: string; context: 'call' | 'room' | 'chat' | 'topic' | 'profile' | 'club'; contextId?: string };
/** What is being reported (R1). */
export type ReportTarget = { type: 'profile' | 'photo' | 'topic' | 'comment' | 'message' | 'call' | 'club' | 'room' | 'gift_note' | 'club_message'; id: string; userId?: string; nickname?: string; /** End the current call first ("Report and leave"). */ leaveCall?: boolean };
/** Who is being blocked (R2). */
export type BlockTarget = { userId: string; nickname: string; onBlocked?: () => void };

type UIState = {
  toasts: Toast[];
  toast: (message: string, tone?: ToastTone, action?: Toast['action']) => void;
  dismissToast: (id: number) => void;

  talkTarget: TalkTarget | null;
  giftTarget: GiftTarget | null;
  reportTarget: ReportTarget | null;
  blockTarget: BlockTarget | null;
  /** The incoming-requests tray (C2) is expanded. */
  incomingTrayOpen: boolean;

  openTalkRequest: (target: TalkTarget) => void;
  openGift: (target: GiftTarget) => void;
  openReport: (target: ReportTarget) => void;
  openBlock: (target: BlockTarget) => void;
  setIncomingTrayOpen: (open: boolean) => void;
  closeOverlay: (which: 'talk' | 'gift' | 'report' | 'block') => void;
};

let nextToastId = 1;

export const useUI = create<UIState>((set, get) => ({
  toasts: [],
  toast: (message, tone = 'info', action) => {
    const id = nextToastId++;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, tone, action }] }));
    setTimeout(() => get().dismissToast(id), action ? 6000 : 3500);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  talkTarget: null,
  giftTarget: null,
  reportTarget: null,
  blockTarget: null,
  incomingTrayOpen: false,

  openTalkRequest: (talkTarget) => set({ talkTarget }),
  openGift: (giftTarget) => set({ giftTarget }),
  openReport: (reportTarget) => set({ reportTarget }),
  openBlock: (blockTarget) => set({ blockTarget }),
  setIncomingTrayOpen: (incomingTrayOpen) => set({ incomingTrayOpen }),
  closeOverlay: (which) => set(which === 'talk' ? { talkTarget: null } : which === 'gift' ? { giftTarget: null } : which === 'report' ? { reportTarget: null } : { blockTarget: null }),
}));

/** Shortcut usable outside React (API error handlers, socket events). */
export const toast = (message: string, tone?: ToastTone) => useUI.getState().toast(message, tone);

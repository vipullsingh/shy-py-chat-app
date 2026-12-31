// Live room endpoints (K4). Contract: docs/api.md "Clubs and rooms".
import { api } from './client';
import type { Room, UserBrief } from './models';

export type RoomMedia = { url: string; token: string; room: string };
export type RoomJoin = { room: Room; media: RoomMedia };
export type RoomSelfAction = 'raise_hand' | 'lower_hand' | 'mute' | 'unmute' | 'to_listener' | 'accept_invite';
export type RoomModAction = 'accept_hand' | 'reject_hand' | 'invite' | 'mute_user' | 'unmute_user' | 'move_to_listeners' | 'remove' | 'make_moderator' | 'remove_moderator' | 'end';
export type RoomAction = RoomSelfAction | RoomModAction;

/** Socket payloads. */
export type RoomChatEvent = { roomId: string; from: UserBrief; text: string; at: string };
export type RoomReactionEvent = { roomId: string; from: UserBrief; emoji: string; at: string };
export type RoomGiftEvent = { roomId?: string; giftId: string; from: UserBrief; toUserId: string; note: string | null };
/** `room.ended`: ended | empty | no_moderator | inactive | max_duration | club_removed. `room.removed`: removed | disconnected. */
export type RoomClosedEvent = { roomId: string; reason: string | null };

export const roomsApi = {
  get: (id: string) => api.get<Room>(`/rooms/${id}`),
  join: (id: string) => api.post<RoomJoin>(`/rooms/${id}/join`),
  leave: (id: string) => api.post<void>(`/rooms/${id}/leave`),
  action: (id: string, action: RoomAction, userId?: string) => api.post<Room>(`/rooms/${id}/action`, userId ? { action, userId } : { action }),
  chat: (id: string, text: string) => api.post<void>(`/rooms/${id}/chat`, { text }),
  react: (id: string, emoji: string) => api.post<void>(`/rooms/${id}/react`, { emoji }),
};

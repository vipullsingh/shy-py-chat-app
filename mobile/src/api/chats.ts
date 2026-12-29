// Private chat endpoints (M1, M2). Contract: docs/api.md "Chats and activity".
import { api, type Page } from './client';
import type { CallJoin, Conversation, Message } from './models';

export type ConversationTab = 'chats' | 'requests' | 'removed';
export type MessageInput = { kind: 'text' | 'photo' | 'voice' | 'sticker'; text?: string; uploadId?: string; replyTo?: string; stickerId?: string; clientId: string };

/** Socket payloads. */
export type MessageNewEvent = { conversation: Conversation; message: Message };
export type TypingEvent = { conversationId: string; userId: string };

export const chatsApi = {
  list: (params: { tab: ConversationTab; q?: string; cursor?: string | null }) => api.get<Page<Conversation>>('/conversations', params),
  open: (userId: string, text: string) => api.post<Conversation>('/conversations', { userId, text }),
  accept: (id: string) => api.post<Conversation | void>(`/conversations/${id}/accept`),
  decline: (id: string) => api.post<void>(`/conversations/${id}/decline`),
  update: (id: string, patch: { pinned?: boolean; muted?: boolean }) => api.patch<Conversation | void>(`/conversations/${id}`, patch),
  remove: (id: string) => api.delete<void>(`/conversations/${id}`),
  restore: (id: string) => api.post<Conversation>(`/conversations/${id}/restore`),
  clear: (id: string) => api.post<void>(`/conversations/${id}/clear`),
  messages: (id: string, before?: string | null) => api.get<Page<Message>>(`/conversations/${id}/messages`, { before }),
  /** M2 search: text messages containing the term, from the whole conversation (newest first). */
  searchMessages: (id: string, q: string) => api.get<Page<Message>>(`/conversations/${id}/messages`, { q, limit: 50 }),
  send: (id: string, input: MessageInput) => api.post<Message>(`/conversations/${id}/messages`, input),
  deleteMessage: (messageId: string, scope: 'me' | 'everyone') => api.delete<void>(`/messages/${messageId}`, { query: { for: scope } }),
  react: (messageId: string, emoji: string | null) => api.put<Message | void>(`/messages/${messageId}/reaction`, { emoji }),
  read: (id: string, upTo: string) => api.post<void>(`/conversations/${id}/read`, { upTo }),
  unblur: (messageId: string) => api.post<void>(`/messages/${messageId}/unblur`),
  /** Direct ring for contacts who allow it. 409 ring_not_allowed → send a talk request instead. */
  ring: (userId: string, type: 'voice' | 'video' = 'voice') => api.post<CallJoin>('/calls/ring', { userId, type }),
};

// Profile area endpoints (P1–P5). Contract: docs/api.md "Me, profiles, faves, visitors, settings" and "Uploads".
import { api, upload, type Page } from './client';
import type { ClubBrief, Conversation, Lang, Me, Topic, UserBrief, UserProfile } from './models';

export type AvatarInput = { kind: 'illustration'; key: string } | { kind: 'photo'; uploadId: string };
export type MePatch = Partial<{
  nickname: string;
  bio: string;
  gender: Me['genderRaw'];
  showGender: boolean;
  state: string | null;
  showState: boolean;
  languages: Lang[];
  interests: string[];
  wishlist: string[];
  avatar: AvatarInput;
  avatarShape: string | null;
  profileColor: string | null;
}>;

export type UploadPurpose = 'avatar' | 'photo' | 'cover' | 'chat_photo' | 'voice';
export type UploadResult = { uploadId: string; url: string; status: 'ok' | 'in_review' };

export type FaveRow = { user: UserBrief; since: string };
export type VisitorRow = { user: UserBrief; lastVisitAt: string; count: number };
export type Visitors = { total: number; items: VisitorRow[]; nextCursor?: string | null; locked?: boolean };

export const profileApi = {
  me: () => api.get<Me>('/me'),
  patchMe: (patch: MePatch) => api.patch<Me>('/me', patch),
  addPhoto: (uploadId: string) => api.post<Me>('/me/photos', { uploadId }),
  removePhoto: (id: string) => api.delete<Me>(`/me/photos/${id}`),
  myTopics: (cursor?: string | null) => api.get<Page<Topic>>('/me/topics', { cursor }),
  myClubs: () => api.get<Page<ClubBrief>>('/clubs', { section: 'mine' }),

  user: (id: string) => api.get<UserProfile>(`/users/${id}`),
  userTopics: (id: string, cursor?: string | null) => api.get<Page<Topic>>(`/users/${id}/topics`, { cursor }),
  userClubs: (id: string) => api.get<Page<ClubBrief>>(`/users/${id}/clubs`),

  faves: (tab: 'mine' | 'fans', cursor?: string | null) => api.get<Page<FaveRow>>('/faves', { tab, cursor }),
  addFave: (userId: string) => api.put<void>(`/faves/${userId}`),
  removeFave: (userId: string) => api.delete<void>(`/faves/${userId}`),
  /** Remove myself from someone else's Faves. */
  removeFan: (userId: string) => api.delete<void>(`/fans/${userId}`),

  visitors: (cursor?: string | null) => api.get<Visitors>('/visitors', { cursor }),

  /** P2 "Message": opens the chat, or creates a message request. */
  startConversation: (userId: string, text: string) => api.post<Conversation>('/conversations', { userId, text }),

  upload: (fileUri: string, purpose: UploadPurpose) => upload<UploadResult>('/uploads', fileUri, { purpose }),
};

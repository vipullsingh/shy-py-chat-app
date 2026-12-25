// POST /uploads. Contract: docs/api.md "Uploads".
import { Platform } from 'react-native';

import { upload } from './client';

export type UploadPurpose = 'avatar' | 'photo' | 'cover' | 'chat_photo' | 'voice';
export type UploadResult = { uploadId: string; url: string; status: 'ok' | 'in_review' };

export const uploadsApi = {
  /** Upload an image picked from the library. */
  image: (uri: string, purpose: Exclude<UploadPurpose, 'voice'>) => upload<UploadResult>('/uploads', uri, { purpose }, /^(blob|data):/.test(uri) ? { name: 'photo.jpg', type: 'image/jpeg' } : {}),
  /** Upload a recorded voice message. Browsers record webm, phones record m4a. */
  voice: (uri: string) => upload<UploadResult>('/uploads', uri, { purpose: 'voice' }, Platform.OS === 'web' ? { name: 'voice.webm', type: 'audio/webm' } : { name: 'voice.m4a', type: 'audio/mp4' }),
};

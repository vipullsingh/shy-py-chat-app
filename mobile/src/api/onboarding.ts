// Onboarding steps O4-O8 and the upload used by the avatar picker. Contract: docs/api.md "Onboarding".
import { api, upload } from './client';
import type { Lang } from './models';
import type { OnboardingStep } from './types';

export type StepResult = { onboardingStep: OnboardingStep };
export type Gender = 'woman' | 'man' | 'non_binary' | 'na';
export type AvatarInput = { kind: 'illustration'; key: string } | { kind: 'photo'; uploadId: string };
export type UploadResult = { uploadId: string; url: string; status: 'ok' | 'in_review' };
export type UploadPurpose = 'avatar' | 'photo' | 'cover' | 'chat_photo' | 'voice';

export const onboardingApi = {
  /** O4. Under 18 answers 403 `underage`: the account is closed and cannot retry. */
  age: (birthDate: string) => api.post<StepResult>('/onboarding/age', { birthDate }),
  /** O5. Stores the rules version and the privacy consent with the time. */
  rules: (rulesVersion: string) => api.post<StepResult>('/onboarding/rules', { rulesVersion, privacyConsent: true }),
  /** O6. */
  profile: (input: { nickname: string; gender: Gender; avatar: AvatarInput }) => api.post<StepResult>('/onboarding/profile', input),
  /** O7. `interests: []` means the user skipped them. */
  interests: (input: { languages: Lang[]; state?: string | null; interests: string[] }) => api.post<StepResult>('/onboarding/interests', input),
  /** O8. */
  permissions: (input: { notifications: boolean; microphone: boolean }) => api.post<StepResult>('/onboarding/permissions', input),
};

/** POST /uploads (multipart). Photos may come back `in_review` until the automated check passes. */
export const uploadFile = (uri: string, purpose: UploadPurpose) => upload<UploadResult>('/uploads', uri, { purpose });

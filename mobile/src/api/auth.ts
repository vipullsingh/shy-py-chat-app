import { api } from './client';
import type { AuthResult, Bootstrap } from './types';

export type OtpStart = { requestId: string; resendAfter: number; expiresIn: number; /** Only returned by dev servers. */ devCode?: string };

export const authApi = {
  /** O2/O3: send a 6-digit code by SMS or email. */
  otpStart: (input: { channel: 'phone'; phone: string } | { channel: 'email'; email: string }) => api.post<OtpStart>('/auth/otp/start', input, { anonymous: true }),
  /** O3: confirm the code. */
  otpVerify: (requestId: string, code: string) => api.post<AuthResult>('/auth/otp/verify', { requestId, code }, { anonymous: true }),
  /** O2: Google or Apple sign-in. */
  oauth: (provider: 'google' | 'apple', idToken: string) => api.post<AuthResult>('/auth/oauth', { provider, idToken }, { anonymous: true }),
  logout: () => api.post<void>('/auth/logout'),
  /** O1: who am I, where is onboarding, remote config, restriction, minimum version. */
  bootstrap: () => api.get<Bootstrap>('/bootstrap'),
};

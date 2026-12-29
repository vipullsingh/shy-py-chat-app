// Shared API types.
// TODO(api): `Me` and `RemoteConfig` are typed loosely until docs/api.md is final. Feature modules
// (src/api/<area>.ts) own the precise types for their endpoints and should tighten these as they go.

export type OnboardingStep = 'age' | 'rules' | 'profile' | 'interests' | 'permissions' | 'done';

export type LanguageLevel = 'learning' | 'good' | 'fluent';
export type Plan = 'free' | 'plus';

export type Me = {
  id: string;
  nickname: string;
  avatarUrl?: string | null;
  plan?: Plan;
  coins?: number;
  rating?: number | null;
  languages?: { code: string; level: LanguageLevel }[];
  interests?: string[];
  state?: string | null;
  [key: string]: unknown;
};

/** Remote-config defaults: every limit and price in the PRD can change without a release. */
export type RemoteConfig = {
  limits?: Record<string, number>;
  prices?: Record<string, number>;
  features?: Record<string, boolean>;
  /** Monthly spending limits offered on S2. */
  spendLimits?: number[];
  [key: string]: unknown;
};

export type Restriction = {
  id: string;
  /** 'ban' locks the app to R3. Lower levels only limit features. */
  level: 'warning' | 'limit' | 'suspension' | 'ban';
  features?: string[];
  rule?: string;
  reason?: string;
  endsAt?: string | null;
  canAppeal?: boolean;
  [key: string]: unknown;
};

export type Bootstrap = {
  me: Me | null;
  onboardingStep: OnboardingStep;
  config: RemoteConfig;
  restriction: Restriction | null;
  /** Lowest supported app version, e.g. "1.0.0". */
  minVersion: string | null;
};

export type AuthTokens = { accessToken: string; refreshToken: string };
export type AuthResult = AuthTokens & { isNew: boolean; onboardingStep: OnboardingStep };

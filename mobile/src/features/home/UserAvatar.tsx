// A person's avatar from the API shape: photo, bundled illustration, or coloured initial.
import type { ViewStyle } from 'react-native';

import type { UserBrief } from '@/api/models';
import { IllustrationAvatar } from '@/features/onboarding/Illustration';
import { Avatar } from '@/ui';

import { avatarPhoto } from './helpers';

export function UserAvatar({ user, size = 40, online, ring, style }: { user: Pick<UserBrief, 'nickname' | 'avatar'> & Partial<Pick<UserBrief, 'online'>>; size?: number; /** Override the dot (defaults to user.online). */ online?: boolean; ring?: boolean | string; style?: ViewStyle }) {
  const dot = online ?? !!user.online;
  const photo = avatarPhoto(user);
  if (!photo && user.avatar?.kind === 'illustration' && user.avatar.key) return <IllustrationAvatar artKey={user.avatar.key} label={user.nickname} size={size} online={dot} ring={ring} style={style} />;
  return <Avatar name={user.nickname} uri={photo} size={size} online={dot} ring={ring} style={style} />;
}

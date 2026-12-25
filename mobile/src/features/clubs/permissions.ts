// The club permission matrix (PRD K5). The server enforces it; the app uses this to decide what to show.
//
// | Permission                              | Leader | Admin      | Member     |
// | Chat and post topics                    | yes    | yes        | yes        |
// | Start a room                            | yes    | if allowed | if allowed |
// | End any room, pause new rooms           | yes    | yes        | no         |
// | Approve join requests                   | yes    | yes        | no         |
// | Delete messages, mute or ban members    | yes    | yes        | no         |
// | Remove room moderator rights            | yes    | yes        | no         |
// | Add or remove admins                    | yes    | no         | no         |
// | Edit club details and access            | yes    | no         | no         |
// | Transfer or delete the club             | yes    | no         | no         |
import type { Club, Member } from '@/api/models';

export type ClubRole = Member['role'];
export type Permission = 'chat' | 'startRoom' | 'manageRooms' | 'approveRequests' | 'moderate' | 'removeRoomModerator' | 'manageAdmins' | 'editClub' | 'transferOrDelete';

const RANK: Record<ClubRole, number> = { member: 1, admin: 2, leader: 3 };

const MIN_ROLE: Record<Exclude<Permission, 'startRoom'>, ClubRole> = {
  chat: 'member',
  manageRooms: 'admin',
  approveRequests: 'admin',
  moderate: 'admin',
  removeRoomModerator: 'admin',
  manageAdmins: 'leader',
  editClub: 'leader',
  transferOrDelete: 'leader',
};

/**
 * May someone with `role` do `permission`? `role` is null for visitors.
 * "Start a room" also depends on the club's `roomStarters` setting and on rooms not being paused.
 */
export function can(role: ClubRole | null | undefined, permission: Permission, club?: Pick<Club, 'roomStarters' | 'roomsPaused'> | null): boolean {
  if (!role) return false;
  if (permission === 'startRoom') {
    if (club?.roomsPaused) return false;
    if (role === 'leader') return true;
    const starters = club?.roomStarters ?? 'leader';
    return starters === 'members' || (starters === 'admins' && role === 'admin');
  }
  return RANK[role] >= RANK[MIN_ROLE[permission]];
}

/** Moderation (mute, ban) only works downwards: an admin cannot act on the leader or another admin. */
export function canModerate(role: ClubRole | null | undefined, target: ClubRole): boolean {
  return can(role, 'moderate') && !!role && RANK[role] > RANK[target];
}

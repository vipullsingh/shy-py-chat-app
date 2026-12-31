// Shared API objects. Copied from the ```ts block in docs/api.md: change the contract first, then this file.

export type Lang = { code: string; level: "learning" | "good" | "fluent" };   // code: en, hi, ta, te, bn, mr, gu, kn, ml, pa, or, ur, as

export type UserBrief = {
  id: string; nickname: string;
  avatar: { kind: "photo" | "illustration"; url: string | null; key: string | null; status: "ok" | "in_review" | "rejected" };
  rating: number | null;            // null until 5 ratings → show "New"
  plus: boolean; online: boolean; available: boolean; inCall: boolean;
  state: string | null;             // only when shared
};

export type UserProfile = UserBrief & {
  bio: string; age: number | null; gender: string | null;      // null when hidden
  languages: Lang[]; interests: string[];
  callCount: number | null; ratingCount: number;
  photos: { id: string; url: string; status: "ok" | "in_review" | "rejected"; reason?: string }[];
  compliments: { tag: string; count: number }[];               // top tags
  gifts: { giftId: string; count: number }[];                  // received, visible ones
  sharedInterests: string[]; sharedClubs: ClubBrief[];
  relation: { isFave: boolean; favedMe: boolean; blockedByMe: boolean; canTalk: boolean; canMessage: boolean; conversationId: string | null };
  acceptingRequests: boolean; privateProfile: boolean;
};

export type Me = UserProfile & {
  shortId: string;                                             // unique numeric-looking id
  phoneMasked: string | null; emailMasked: string | null;
  coins: number; plan: { tier: "free" | "plus"; renewsAt: string | null; productId: string | null; status: "active" | "grace" | "none" };
  favesCount: number; visitorsCount: number; newVisitors: boolean;
  genderRaw: "woman" | "man" | "non_binary" | "na"; stateRaw: string | null; birthYear: number;
  nicknameChangeAt: string | null;                             // when the nickname can change again
  availableToTalk: boolean; wishlist: string[]; avatarShape: string | null; profileColor: string | null;
  profileChecklist: { key: string; done: boolean }[];
};

export type Topic = {
  id: string; author: UserBrief; text: string; language: string; category: string;
  audience: "everyone" | "faves" | "club"; clubId: string | null;
  callsAllowed: boolean; commentsAllowed: boolean;
  promoted: boolean; promoDesign: string | null; promotedUntil: string | null;
  status: "active" | "closed" | "held" | "rejected" | "deleted"; rejectReason?: string;
  commentCount: number; likeCount: number; likedByMe: boolean; mine: boolean;
  wakeAt: string | null; createdAt: string; expiresAt: string;
};

export type Comment = {
  id: string; topicId: string; author: UserBrief | null; parentId: string | null;
  text: string | null;              // null when removed → show "Comment removed"
  likeCount: number; likedByMe: boolean; createdAt: string; replies?: Comment[];
};

export type TalkRequest = {
  id: string; from: UserBrief; to: UserBrief; topic: { id: string; text: string } | null; note: string;
  source: "feed" | "topic" | "carousel" | "profile" | "chat" | "wake";
  status: "waiting" | "accepted" | "declined" | "cancelled" | "expired";
  fromIsFave: boolean; fromLanguages: Lang[]; createdAt: string; expiresAt: string; callId: string | null;
};

export type Call = {
  id: string; type: "voice" | "video"; peer: UserBrief | null;   // null → "Unavailable user"
  topic: { id: string; text: string } | null;
  status: "connecting" | "active" | "ended";
  startedAt: string | null; endedAt: string | null; durationSec: number;
  endReason: "hangup" | "peer_hangup" | "dropped" | "moderation" | "blocked" | "failed" | null;
  firstCallWithPeer: boolean; peerIsFave: boolean; ratedByMe: boolean;
};
export type CallJoin = { call: Call; media: { url: string; token: string; room: string } };   // media token lasts one call

export type ClubBrief = { id: string; name: string; description: string; coverUrl: string | null; language: string; category: string;
  access: "public" | "request" | "private"; memberCount: number; live: { roomId: string; title: string; listeners: number } | null;
  myRole: "leader" | "admin" | "member" | null; myStatus: "member" | "requested" | "banned" | null; muted: boolean; full?: boolean };
export type Club = ClubBrief & { rules: string[]; leaders: UserBrief[]; roomStarters: "members" | "admins" | "leader";
  slowModeSec: number; roomsPaused: boolean; full: boolean; banReason?: string; leadershipOffered?: boolean };
export type ClubMessage = { id: string; clubId: string; author: UserBrief | null; kind: "text" | "photo" | "voice" | "sticker" | "gift" | "system";
  text: string | null; mediaUrl: string | null; durationSec: number | null; replyTo: string | null;
  reactions: { emoji: string; count: number; mine: boolean }[]; hidden: boolean; createdAt: string };
export type Member = { user: UserBrief; role: "leader" | "admin" | "member"; joinedAt: string; mutedUntil: string | null };

export type Room = { id: string; clubId: string; clubName: string; title: string; status: "live" | "ending" | "ended"; endsAt: string | null;
  closesAt?: string | null; closeReason?: "no_moderator" | "inactive" | "max_duration" | null;   // the earliest close the server has scheduled
  speakers: RoomPerson[]; listeners: RoomPerson[]; listenerCount: number; me: RoomPerson | null };
export type RoomPerson = { user: UserBrief; role: "speaker" | "listener"; moderator: boolean; muted: boolean; mutedByModerator?: boolean; handRaised: boolean; invited: boolean };

export type Conversation = { id: string; peer: UserBrief | null; lastMessage: Message | null; unread: number; pinned: boolean; muted: boolean;
  status: "active" | "request" | "blocked" | "unavailable"; requestFromMe: boolean; canRing: boolean; updatedAt: string };
export type Message = { id: string; conversationId: string; fromMe: boolean; kind: "text" | "photo" | "voice" | "sticker" | "gift" | "system";
  text: string | null; mediaUrl: string | null; blurred: boolean; durationSec: number | null; replyTo: string | null;
  reactions: { emoji: string; mine: boolean }[]; status: "sent" | "delivered" | "read" | "deleted"; createdAt: string };

export type Activity = { id: string; kind: "comment" | "reply" | "like" | "fave" | "gift" | "club_invite" | "club_role" | "room_live" | "moderation" | "report_update" | "account";
  actors: UserBrief[]; actorCount: number; text: string; target: { type: "topic" | "user" | "club" | "room" | "restriction" | "coins" | "export" | "ticket" | "rules" | "clubs" | "gift" | "account"; id: string } | null;
  read: boolean; sticky: boolean; createdAt: string };

export type Gift = { id: string; name: string; category: string; coins: number; art: string; color: string };   // art = icon name
export type CoinEntry = { id: string; amount: number; reason: "purchase" | "gift_sent" | "promote" | "plus_monthly" | "refund" | "gift_refund" | "promo_refund" | "admin";
  note: string; balanceAfter: number; createdAt: string };
export type Restriction = { id: string; level: "warning" | "limit" | "suspension" | "ban"; features: ("calls" | "posting" | "messages")[];
  rule: string; reason: string; content: string | null; startsAt: string; endsAt: string | null;
  appeal: { status: "none" | "pending" | "upheld" | "overturned"; text?: string; reply?: string; decidedAt?: string } };


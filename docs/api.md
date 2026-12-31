# ShyPy API contract (v1)

The single agreement between `backend/` (Go) and `mobile/` (Expo). Change this file first, then both sides.
Screen IDs (O1, H1, …) refer to `ref/ShyPy PRD.md`.

## Conventions

- Base path `/v1`. JSON, camelCase keys. Times are RFC 3339 UTC strings. IDs are UUID strings.
- Auth: `Authorization: Bearer <accessToken>` on everything except `/v1/auth/*` (but `POST /v1/auth/logout` needs it), `/v1/health`, `/v1/meta`, `GET /v1/media/{key}` and the other routes marked public below.
- Errors: non-2xx with `{"error":{"code":"snake_case","message":"Human text","details":{}}}`.
  Common codes: `unauthorized` 401, `forbidden` 403, `not_found` 404, `validation` 422 (details: field → reason),
  `limit_reached` 429 (details: `{limit, resetsAt, plusRemoves}`; `resetsAt` is absent or null for a cap that does not reset, such as photos, Faves, pins and clubs; the monthly spending limit sends `{limit, spent, plusRemoves}`), `restricted` 403 (details: `{id, level, rule, endsAt, feature}`, a short form of the restriction; `GET /restriction/{id}` has the rest), `bad_request` 400 (a body that is not valid JSON),
  `blocked` 403, `conflict` 409, `rate_limited` 429 (details: `{retryInSec}`, also in `Retry-After`), `feature_off` 403 (a later release that is not switched on), `content_rejected` 422 (details: `{reason}` for text; `{reasonCode:"nudity"|"minor"|"violence"|"other"}` for a photo), `plus_required` 402, `insufficient_coins` 402.
- Analytics: the server records the PRD §11 events itself when the matching request succeeds, only for people who gave the `analytics` consent, with no text of any kind. Clients send `X-App-Version` and `X-Platform` (short plain tokens) on every call so events carry them. Withdrawing the consent deletes the person's events.
- Lists: `?cursor=&limit=` (default 20, max 50) → `{"items":[…],"nextCursor":"…"|null}`.
- Idempotency: money-moving POSTs accept an `Idempotency-Key` header; a repeat returns the first result.
- Limits, blocks and roles are enforced by the server; the app only reflects them.
- Every limit/price below is a default from `config` (see `GET /v1/bootstrap`).

## Shared objects

```ts
type Lang = { code: string; level: "learning" | "good" | "fluent" };   // code: en, hi, ta, te, bn, mr, gu, kn, ml, pa, or, ur, as

type UserBrief = {
  id: string; nickname: string;
  avatar: { kind: "photo" | "illustration"; url: string | null; key: string | null; status: "ok" | "in_review" | "rejected" };
  rating: number | null;            // null until 5 ratings → show "New"
  plus: boolean; online: boolean; available: boolean; inCall: boolean;
  state: string | null;             // only when shared
};

type UserProfile = UserBrief & {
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

type Me = UserProfile & {
  shortId: string;                                             // unique numeric-looking id
  phoneMasked: string | null; emailMasked: string | null;
  coins: number; plan: { tier: "free" | "plus"; renewsAt: string | null; productId: string | null; status: "active" | "grace" | "none" };
  favesCount: number; visitorsCount: number; newVisitors: boolean;
  genderRaw: "woman" | "man" | "non_binary" | "na"; stateRaw: string | null; birthYear: number;
  nicknameChangeAt: string | null;                             // when the nickname can change again
  availableToTalk: boolean; wishlist: string[]; avatarShape: string | null; profileColor: string | null;
  profileChecklist: { key: string; done: boolean }[];
};

type Topic = {
  id: string; author: UserBrief; text: string; language: string; category: string;
  audience: "everyone" | "faves" | "club"; clubId: string | null;
  callsAllowed: boolean; commentsAllowed: boolean;
  promoted: boolean; promoDesign: string | null; promotedUntil: string | null;
  status: "active" | "closed" | "held" | "rejected" | "deleted"; rejectReason?: string;
  commentCount: number; likeCount: number; likedByMe: boolean; mine: boolean;
  wakeAt: string | null; createdAt: string; expiresAt: string;
};

type Comment = {
  id: string; topicId: string; author: UserBrief | null; parentId: string | null;
  text: string | null;              // null when removed → show "Comment removed"
  likeCount: number; likedByMe: boolean; createdAt: string; replies?: Comment[];
};

type TalkRequest = {
  id: string; from: UserBrief; to: UserBrief; topic: { id: string; text: string } | null; note: string;
  source: "feed" | "topic" | "carousel" | "profile" | "chat" | "wake";
  status: "waiting" | "accepted" | "declined" | "cancelled" | "expired";
  fromIsFave: boolean; fromLanguages: Lang[]; createdAt: string; expiresAt: string; callId: string | null;
};

type Call = {
  id: string; type: "voice" | "video"; peer: UserBrief | null;   // null → "Unavailable user"
  topic: { id: string; text: string } | null;
  status: "connecting" | "active" | "ended";
  startedAt: string | null; endedAt: string | null; durationSec: number;
  endReason: "hangup" | "peer_hangup" | "dropped" | "moderation" | "blocked" | "failed" | null;   // "blocked" is shown only to the person who blocked; the other sees "peer_hangup"
  firstCallWithPeer: boolean; peerIsFave: boolean; ratedByMe: boolean;
};
type CallJoin = { call: Call; media: { url: string; token: string; room: string } };   // media token lasts one call

type ClubBrief = { id: string; name: string; description: string; coverUrl: string | null; language: string; category: string;
  access: "public" | "request" | "private"; memberCount: number; live: { roomId: string; title: string; listeners: number } | null;
  myRole: "leader" | "admin" | "member" | null; myStatus: "member" | "requested" | "banned" | null; muted: boolean; full: boolean };
type Club = ClubBrief & { rules: string[]; leaders: UserBrief[]; roomStarters: "members" | "admins" | "leader";
  slowModeSec: number; roomsPaused: boolean; banReason?: string; leadershipOffered?: boolean };   // banReason: only for a viewer banned from this club. leadershipOffered: this viewer is asked to lead (K5)
type ClubMessage = { id: string; clubId: string; author: UserBrief | null; kind: "text" | "photo" | "voice" | "sticker" | "gift" | "system";
  text: string | null; mediaUrl: string | null; durationSec: number | null; replyTo: string | null;
  reactions: { emoji: string; count: number; mine: boolean }[]; hidden: boolean; createdAt: string };
type Member = { user: UserBrief; role: "leader" | "admin" | "member"; joinedAt: string; mutedUntil: string | null };

type Room = { id: string; clubId: string; clubName: string; title: string; status: "live" | "ending" | "ended"; endsAt: string | null;
  closesAt: string | null; closeReason: "no_moderator" | "inactive" | "max_duration" | null;   // the earliest close the server has scheduled; both null once ended
  speakers: RoomPerson[]; listeners: RoomPerson[]; listenerCount: number; me: RoomPerson | null };
type RoomPerson = { user: UserBrief; role: "speaker" | "listener"; moderator: boolean; muted: boolean; mutedByModerator: boolean; handRaised: boolean; invited: boolean };

type Conversation = { id: string; peer: UserBrief | null; lastMessage: Message | null; unread: number; pinned: boolean; muted: boolean;
  status: "active" | "request" | "blocked" | "unavailable"; requestFromMe: boolean; canRing: boolean; updatedAt: string };
type Message = { id: string; conversationId: string; fromMe: boolean; kind: "text" | "photo" | "voice" | "sticker" | "gift" | "system";
  text: string | null; mediaUrl: string | null; blurred: boolean; durationSec: number | null; replyTo: string | null;
  reactions: { emoji: string; mine: boolean }[]; status: "sent" | "delivered" | "read" | "deleted"; createdAt: string };

type Activity = { id: string; kind: "comment" | "reply" | "like" | "fave" | "gift" | "club_invite" | "club_role" | "room_live" | "moderation" | "report_update" | "account";
  actors: UserBrief[]; actorCount: number; text: string; target: { type: "topic" | "user" | "club" | "room" | "restriction" | "coins" | "export" | "ticket" | "rules" | "clubs" | "gift" | "account"; id: string } | null;   // "gift": a received gift that has a note; "account": the Account screen
  read: boolean; sticky: boolean; createdAt: string };

type Gift = { id: string; name: string; category: string; coins: number; art: string; color: string };   // art = icon name
type CoinEntry = { id: string; amount: number; reason: "purchase" | "gift_sent" | "promote" | "plus_monthly" | "refund" | "gift_refund" | "promo_refund" | "admin";
  note: string; balanceAfter: number; createdAt: string };
type Restriction = { id: string; level: "warning" | "limit" | "suspension" | "ban"; features: ("calls" | "posting" | "messages")[];
  rule: string; reason: string; content: string | null; startsAt: string; endsAt: string | null;
  appeal: { status: "none" | "pending" | "upheld" | "overturned"; text?: string; reply?: string; decidedAt?: string } };
```

## Meta and auth (O1–O3)

| Method | Path | Body → Result |
| --- | --- | --- |
| GET | `/health` | → `{ok:true}` |
| GET | `/meta` | → `{signIn:{phone,email,google,apple}, shareBaseUrl, minVersion:{ios,android}, languages:[{code,name,nativeName}], states:[string], categories:[{key,name}], interestGroups:[{name,items:[string]}], starterPrompts:[{key,name}], illustrations:[string], reportReasons:[{key,name}], complimentTags:[{key,name}], clubCategories:[{key,name}], presetClubRules:[string], supportServices:[{name,phone}], grievanceOfficer:{name,email,address}, hi:{states, interests, interestGroups, categories, starterPrompts, clubCategories, complimentTags, presetClubRules}}`. Each `hi` entry maps the English name (or the key, for `{key,name}` lists) to its Hindi name; the stored value stays the English name or key. `signIn` says which sign-in methods work on this server (booleans): phone needs an SMS provider, email an SMTP server, Google and Apple their client ids; a dev server offers all four. The app shows only those. `shareBaseUrl` is where shared links point (see "Shared links") |
| POST | `/auth/otp/start` | `{channel:"phone"\|"email", phone?, email?}` → `{requestId, resendAfter:30, expiresIn:600, devCode?}`. Errors: `unsupported_country`, `resend_too_soon` (details.retryAt), `too_many_attempts` (locked after wrong codes, details.retryAt) |
| POST | `/auth/otp/verify` | `{requestId, code}` → `{accessToken, refreshToken, isNew, onboardingStep}`. Errors: `wrong_code` (details.attemptsLeft), `expired_code`, `too_many_attempts` |
| POST | `/auth/oauth` | `{provider:"google"\|"apple", idToken}` → same as verify |
| POST | `/auth/refresh` | `{refreshToken}` → `{accessToken, refreshToken}` |
| POST | `/auth/logout` | → 204 |
| GET | `/bootstrap` | → `{me: Me\|null, onboardingStep:"age"\|"rules"\|"profile"\|"interests"\|"permissions"\|"done", config: Config, restriction: Restriction\|null, rulesVersion: string, badges:{home:boolean, clubs:boolean, chats:number, profile:boolean}}` |

`Config` = `{limits:{…numbers}, promote:[{hours,coins}], plusPlans:[{productId,months,inr}], coinPacks:[{productId,coins,inr}], spendLimits:[number], features:{clubs,money,video,games,limits}}`.

## Onboarding (O4–O8)

| Method | Path | Body → Result |
| --- | --- | --- |
| POST | `/onboarding/age` | `{birthDate:"YYYY-MM-DD"}` → `{onboardingStep}`. Under 18 → 403 `underage` (account is closed, cannot retry) |
| POST | `/onboarding/rules` | `{rulesVersion, privacyConsent:true}` → `{onboardingStep}` |
| POST | `/onboarding/profile` | `{nickname, gender, avatar:{kind:"illustration", key}\|{kind:"photo", uploadId}}` → `{onboardingStep}` |
| POST | `/onboarding/interests` | `{languages: Lang[], state?: string\|null, interests: string[]}` (interests may be `[]` = skipped) → `{onboardingStep}` |
| POST | `/onboarding/permissions` | `{notifications:boolean, microphone:boolean}` → `{onboardingStep}`: `"done"`, or `"rules"` when the rules changed meanwhile |

## Uploads

| POST | `/uploads` | multipart `file`, `purpose:"avatar"\|"photo"\|"cover"\|"chat_photo"\|"voice"` → `{uploadId, url, status:"ok"\|"in_review"}` |
| GET | `/media/{key}` | serves the file (dev storage) |

## Me, profiles, faves, visitors, settings (P1–P9)

| Method | Path | Body → Result |
| --- | --- | --- |
| GET | `/me` | → `Me` |
| PATCH | `/me` | any of `{nickname, bio, gender, showGender, state, showState, languages, interests, wishlist, avatar, avatarShape, profileColor}` → `Me` (nickname once per 14 days → `limit_reached`; shape/colour need Plus) |
| POST | `/me/photos` | `{uploadId}` → `Me` (max 5) · DELETE `/me/photos/{id}` → `Me` |
| PUT | `/me/availability` | `{available:boolean}` → `{available, expiresAt}` (auto-off after 30 min idle) |
| GET | `/me/topics` | list of `Topic` (includes closed) |
| GET | `/users/{id}` | → `UserProfile` (records a visit unless private browsing). 404 when blocked either way |
| GET | `/users/{id}/topics` · `/users/{id}/clubs` | lists |
| GET | `/faves?tab=mine\|fans` | list of `{user: UserBrief, since}` (available first) |
| PUT / DELETE | `/faves/{userId}` | add (limit 500, notifies) / remove → 204 |
| DELETE | `/fans/{userId}` | remove myself from their Faves → 204 |
| GET | `/visitors` | Plus: `{total, items:[{user, lastVisitAt, count}], nextCursor}` · Free: `{total, items:[], nextCursor:null, locked:true}` (`locked` is `false` for Plus) |
| GET / PATCH | `/settings/privacy` | `{whoCanTalk:"everyone"\|"faves"\|"none", whoCanMessage:"everyone"\|"called"\|"none", whoCanRing:"faves"\|"none", topicStates:{mode:"all"\|"include"\|"exclude", states:[string]}, showOnline, showAge, showGender, showCallCount, readReceipts, appearInSearch, privateBrowsing}` |
| GET / PATCH | `/settings/notifications` | `{talkRequests, messages, messageRequests, comments, favesTopic, favesAvailable, clubRooms, clubMentions, gifts, offers, quietHours:{enabled, start:"23:00", end:"07:00", tz}}` |
| GET / PATCH | `/settings/app` | `{language:"en"\|"hi", theme:"system"\|"light"\|"dark", noiseSuppression, useLessData}` |
| POST | `/devices` | `{platform, pushToken, model, appVersion}` → `{deviceId}`. Push data carries `kind`; talk-request pushes also carry `collapseKey:"talk_requests"` and either `requestId` (the first waiting request) or `count` (grouped follow-ups that replace it) |
| GET | `/account` | → `{methods:[{kind:"phone"\|"email"\|"google"\|"apple", label, verified}], devices:[{id, model, platform, lastSeenAt, current}], deletion:{scheduledFor}\|null}` |
| POST | `/account/methods` | `{requestId, code}` (a code from `/auth/otp/start` sent to the new phone or email) or `{provider:"google"\|"apple", idToken}` → same as `GET /account`. Adds the method, or replaces the one of the same kind. Needs a session signed in within `limits.reauthMinutes`, else 403 `reauth_required`. Errors: `wrong_code`, `expired_code`, `too_many_attempts`, `invalid_token`, 409 `method_in_use` (belongs to another account). Sends an `account` notice (target `account`) |
| DELETE | `/account/methods/{kind}` | → same as `GET /account`. 409 `last_method` when it is the only one; 404 when not set; 403 `reauth_required` as above. Sends an `account` notice |
| DELETE | `/account/devices/{id}` | log a device out → 204 |
| POST | `/account/export` | → `{status:"queued"\|"ready", ticket, downloadUrl?, expiresAt?}`. Builds a zip of the person's own data in the background and sends an `account` Activity notice (target `export`) when ready; asking again returns the same archive. `downloadUrl` (`GET /exports/{key}`, no sign-in, unguessable) works for `limits.exportDays` days. With `STORAGE=s3` the archive is kept in the private bucket (`S3_PRIVATE_BUCKET`) and still served by this route |
| POST | `/account/break` | take a break (hide + mute until next sign-in) → 204 |
| POST | `/account/delete` | `{reason?}` → `{scheduledFor}` (14 days). Needs a session opened by a sign-in in the last `limits.reauthMinutes` minutes (a token refresh does not count), else 403 `reauth_required` · POST `/account/delete/cancel` → 204 |
| GET | `/consents` | → `[{key, title, description, granted, at}]` · PUT `/consents/{key}` `{granted}` → the consent |
| POST | `/grievances` | `{subject, text}` → `{ticket}` · POST `/support/contact` `{subject, text, email?}` → `{ticket}` (works when restricted). A grievance is due in `limits.grievanceDays` days |
| GET | `/tickets` | my grievances and support requests, newest first: list of `{ticket, kind, subject, text, status:"open"\|"closed", createdAt, dueAt, reply, repliedAt}` |
| GET | `/blocks` | list of `{user, since}` |

## Topics, feed, search, carousel (H1–H7)

| Method | Path | Body → Result |
| --- | --- | --- |
| GET | `/feed?tab=foryou\|new\|faves&language=&category=&state=&availableNow=&ageMin=&ageMax=&countOnly=` | list of `Topic` (promoted ≤ 1 in 8). `countOnly=1` → `{count}`. State/age filters need Plus |
| GET | `/feed/new-count?since=` plus the same `tab` and filter parameters as `/feed` | → `{count}` of topics newer than `since` that the feed would show |
| GET | `/topics/quota` | → `{used, limit:number\|null, remaining:number\|null, resetsAt}`: today's free topics (IST day). `limit` and `remaining` are null for Plus members and when limits are off |
| POST | `/topics` | `{text, language, category, audience, clubId?, callsAllowed, wakeAt?}` → `Topic` (status may be `held`). Errors: `validation`, `content_rejected`, `limit_reached` |
| GET | `/topics/{id}` | → `Topic` |
| PATCH | `/topics/{id}` | author: `{callsAllowed?, commentsAllowed?, status?:"closed"}` → `Topic` · DELETE → 204 |
| PUT / DELETE | `/topics/{id}/like` | → `{likeCount, likedByMe}` |
| POST | `/topics/{id}/hide` | → 204 |
| GET | `/topics/{id}/comments` | list of top-level `Comment` with `replies` |
| POST | `/topics/{id}/comments` | `{text, parentId?}` → `Comment` · DELETE `/comments/{id}` (author of comment or topic) · PUT/DELETE `/comments/{id}/like` |
| POST | `/topics/{id}/promote` | `{hours, design}` + Idempotency-Key (required, else 422 `validation`) → `{topic, balance}`. When a promotion ends without the topic having been served in a promoted feed slot, and the topic was not taken down, the coins come back as `promo_refund` ledger entries with an `account` notice (target `coins`) |
| GET | `/search?q=&type=topics\|people\|clubs` | list of `Topic` \| `UserBrief` \| `ClubBrief` · GET `/search/suggest` → `{recent:[string], trending:[string]}` |
| GET | `/carousel` | → `{cards:[UserProfile & {topic: {id,text}\|null}], remainingCards:number\|null, remainingRequests:number\|null, resetsAt}`. Needs `availableToTalk` → 409 `switch_off` |
| POST | `/carousel/skip` | `{userId}` → 204 · POST `/carousel/undo` → `{card}` (Plus) |

## Talk requests and calls (C1–C8)

| Method | Path | Body → Result |
| --- | --- | --- |
| POST | `/talk-requests` | `{toUserId, topicId?, note?, source?}` (`source` defaults to `profile`) → `TalkRequest`. Errors: `limit_reached`, `blocked`, `content_rejected` (the note), and 409 `too_many_waiting` (3), `asked_recently` (details.retryAt), `user_busy`, `requests_off`, `already_in_call`, `request_closed` (wake) |
| GET | `/talk-requests?box=incoming\|outgoing` | waiting requests, newest first, Faves pinned |
| POST | `/talk-requests/{id}/accept` | → `CallJoin` (atomic: 409 `already_in_call` / `request_closed`) |
| POST | `/talk-requests/{id}/skip` · `/cancel` | → 204 |
| POST | `/calls/ring` | `{userId, type?}` direct ring for contacts who allow it → `CallJoin`, else 409 `ring_not_allowed` (send a talk request instead), 409 `user_busy` or `already_in_call`, 403 `blocked`. `type:"video"` starts a voice call unless video is on and the two have a conversation |
| GET | `/calls/{id}` | → `Call` · POST `/calls/{id}/join` → `CallJoin` (fresh media token; used by the accepted requester) |
| POST | `/calls/{id}/connected` | first audio heard → `Call` |
| POST | `/calls/{id}/end` | `{reason?:"hangup"\|"failed"\|"report"}` → `Call` |
| POST | `/calls/{id}/video` | `{action:"request"\|"accept"\|"decline"\|"off"}` → 204 (needs ≥ 2 min voice or existing contact) |
| POST | `/calls/{id}/game` | `{action:"invite"\|"accept"\|"decline"\|"next"\|"skip"\|"end", game?}` → `{game: GameState\|null}` |
| POST | `/calls/{id}/hold` | `{held: boolean}` → 204. Tells the other person that this one took an ordinary phone call and the call is waiting (`true`), or that they are back (`false`); sent as `call.hold`. Nothing is stored. 409 `call_not_active` unless the call is active |
| POST | `/calls/{id}/chat` | `{text}` → 204 (in-call text; dropped when the call ends unless the two are chat contacts by then, see `call.chat.kept`) |
| POST | `/calls/{id}/rate` | `{stars:1..5, tags?:[string]}` (at most 5 tags) → 204 (only ended calls of `limits.rateMinCallSec`, 60 s, or longer) |
| GET | `/calls` | history, last 100 · DELETE `/calls/{id}` removes from my history |

`GameState = {game:"questions"|"truths"|"rather"|"guess", status:"invited"|"active", invitedBy, card:{index, text, textHi, options?, optionsHi?}, turnUserId}`. Each phone shows the card in its own language.

## Clubs and rooms (K1–K6)

| Method | Path | Body → Result |
| --- | --- | --- |
| GET | `/clubs?section=live\|mine\|discover\|suggested&category=&q=` | list of `ClubBrief` |
| POST | `/clubs` | `{name, description?, coverUploadId?, language?, category?, access?, roomStarters?, rules?:[string]}` (defaults: `en`, `other`, `public`, `admins`, no rules) → `Club`. Errors: `not_eligible` (details.reason), `limit_reached`, `content_rejected` |
| GET / PATCH / DELETE | `/clubs/{id}` | `Club` · leader edits · delete needs `{confirmName}` |
| POST | `/clubs/{id}/join` · `/leave` · `/mute` `{muted}` | → `ClubBrief` |
| GET | `/clubs/{id}/messages` | list of `ClubMessage` (newest first; visitors get last 20 of public clubs) |
| POST | `/clubs/{id}/messages` | `{kind, text?, uploadId?, replyTo?, stickerId?}` → `ClubMessage` (slow mode → `slow_mode` details.retryInSec) |
| DELETE | `/clubs/{id}/messages/{mid}` · PUT `/clubs/{id}/messages/{mid}/reaction` `{emoji\|null}` | |
| GET | `/clubs/{id}/topics` | list of `Topic` |
| GET | `/clubs/{id}/members?role=&q=` | list of `Member` · GET `/clubs/{id}/join-requests` list of `{user, at}` |
| POST | `/clubs/{id}/join-requests/{userId}` | `{approve:boolean}` |
| PATCH | `/clubs/{id}/members/{userId}` | `{role?:"admin"\|"member", muteFor?:"1h"\|"1d"\|"7d"\|null}` · DELETE = ban `{reason}` |
| GET | `/clubs/{id}/bans` · DELETE `/clubs/{id}/bans/{userId}` | |
| POST | `/clubs/{id}/transfer` | `{toUserId}` |
| POST | `/clubs/{id}/leadership-offer` | `{accept: boolean}` → `Club`. Only for the admin with `leadershipOffered` (the leader has been inactive for `limits.leaderInactiveDays`). Accepting makes them leader; declining, or no answer in `limits.leaderOfferDays` days, passes the offer to the next longest-serving admin. 409 `no_offer` when there is none or the leader is active again |
| POST | `/clubs/{id}/invite` | `{userIds:[…]}` |
| GET | `/clubs/{id}/reports` | list of `{id, target:{type,id,preview}, reason, count, lastAt}` |
| POST | `/clubs/{id}/reports/{rid}` | `{action:"dismiss"\|"delete"\|"mute_1h"\|"mute_1d"\|"mute_7d"\|"ban", reason?}`. `reason` is what a banned member is told; without it the reason names what the report was about |
| POST | `/clubs/{id}/rooms` | `{title}` → `{room: Room, media}` |
| GET | `/rooms/{id}` | → `Room` · POST `/rooms/{id}/join` → `{room, media}` (listeners join muted; removed people get `removed`) |
| POST | `/rooms/{id}/leave` | → 204 (last moderator leaving starts the 2-minute countdown). The server also takes out a person who has had no connection to the room's audio for `limits.roomGhostSec`: the same as leaving, and they get `room.removed` with reason `disconnected` and may join again |
| POST | `/rooms/{id}/action` | `{action, userId?}` → `Room`. Self: `raise_hand`, `lower_hand`, `mute`, `unmute`, `to_listener`, `accept_invite`. Moderator: `accept_hand`, `reject_hand`, `invite`, `mute_user`, `unmute_user`, `move_to_listeners`, `remove`, `make_moderator`, `remove_moderator`, `end` (the club's leader and admins may also `end` and `remove_moderator` without being room moderators; a room moderator cannot `remove` the club's leader or an admin: 403 `forbidden`). After `mute_user` the speaker's own `unmute` is 409 `muted_by_moderator` until a moderator sends `unmute_user` (which lifts the mute but does not turn the microphone on). `mute_user`, `move_to_listeners`, `to_listener` and `remove` also revoke publishing or disconnect the person on the media server |
| POST | `/rooms/{id}/chat` `{text}` · `/rooms/{id}/react` `{emoji}` | → 204 |

## Chats and activity (M1–M3)

| Method | Path | Body → Result |
| --- | --- | --- |
| GET | `/conversations?tab=chats\|requests\|removed&q=` | list of `Conversation`. `removed` = chats the caller deleted for themselves, newest removal first |
| POST | `/conversations` | `{userId, text}` → `Conversation` (opens the chat, or creates a message request: text only, 5/day free) |
| POST | `/conversations/{id}/accept` · `/decline` | request actions |
| PATCH | `/conversations/{id}` | `{pinned?, muted?}` (max 5 pinned) · DELETE = delete for me · POST `/conversations/{id}/clear` · POST `/conversations/{id}/restore` → `Conversation` (back in the chats list; cleared messages stay cleared) |
| GET | `/conversations/{id}/messages?before=&q=` | list of `Message`, newest first. `q` (2 to 64 characters) returns only text messages containing it, across the whole conversation |
| POST | `/conversations/{id}/messages` | `{kind?, text?, uploadId?, replyTo?, stickerId?, clientId?}` (`kind` defaults to `text`; a repeat with the same `clientId`, at most 64 characters, returns the first message) → `Message`. A photo still being checked → 409 `in_review` (also on club messages) |
| DELETE | `/messages/{id}?for=me\|everyone` | everyone within 1 hour |
| PUT | `/messages/{id}/reaction` | `{emoji\|null}` |
| POST | `/conversations/{id}/read` | `{upTo?: messageId}` (everything when omitted) → 204 |
| POST | `/messages/{id}/unblur` | → 204 |
| GET | `/activity?kind=` | list of `Activity` from the last `limits.activityDays` days (`kind` is one kind; all when omitted) · POST `/activity/read` `{ids?:[…]}` (all when omitted; sticky moderation notices need opening) |

## Money (S1–S3, H5)

| Method | Path | Body → Result |
| --- | --- | --- |
| GET | `/plus` | → `{plan: Me["plan"], plans:[{productId, months, inr, perMonthInr, best}], benefits:[{key, free, plus}]}` |
| POST | `/plus/verify` | `{platform:"ios"\|"android"\|"dev", productId, receipt}` + Idempotency-Key → `{plan}` · POST `/plus/restore` `{platform, receipts:[…]}` |
| GET | `/coins` | → `{balance, packs:[{productId, coins, inr}], monthlyLimit: number\|null, spentThisMonth, paused:boolean}` |
| POST | `/coins/verify` | `{platform, productId, receipt}` + Idempotency-Key → `{balance}` |
| GET | `/coins/history` | list of `CoinEntry` · PUT `/coins/limit` `{monthlyLimit: number\|null}` |
| GET | `/gifts?for=userId` | → `{gifts: Gift[], wishlist:[giftId], balance, receiverAccepts:boolean}` |
| POST | `/gifts/send` | `{toUserId, giftId, note?, context:{type:"call"\|"room"\|"chat"\|"topic"\|"profile"\|"club", id?}, confirmLarge?}` + Idempotency-Key → `{balance}`. The Idempotency-Key header is required (422 `validation` without it). `context.id` is required for `call`, `room` and `club`. Also possible: 409 `gifts_paused`, 403 `blocked`, 403 `restricted`, 404 for an unknown receiver; `spending_paused` is 402. A `club` gift needs both people to be members of that club, and adds a `gift` message to the club chat (text `<gift> → <receiver>`, author = sender; the note is not shown to the club). Errors: `insufficient_coins`, `gifts_off`, `confirm_required` (> 500 coins), `spending_paused`, `limit_reached` |
| GET | `/gifts/received/{id}` | → `{id, giftId, from: UserBrief\|null, note, createdAt}`: one gift the caller received (404 for anyone else). `id` is the id to report as `gift_note` |
| DELETE | `/me/gifts/{giftId}` | hide a received gift |

`platform:"dev"` is accepted only when the server runs with `ENV=dev` and grants the product without a store receipt.

## Safety (R1–R3)

| Method | Path | Body → Result |
| --- | --- | --- |
| POST | `/reports` | `{target:{type:"profile"\|"photo"\|"topic"\|"comment"\|"message"\|"call"\|"club"\|"room"\|"gift_note"\|"club_message", id}, reason, details?, alsoBlock?}` → `{id, supportServices?}` (chat reports attach the last 20 messages). A call can be reported for `limits.callReportDays` days, then 409 `report_window_closed` |
| PUT / DELETE | `/blocks/{userId}` | `{alsoReport?}` → 204 (ends an active call, cancels waiting requests) |
| GET | `/restriction` | → `Restriction\|null` · POST `/restriction/{id}/appeal` `{text}` (one per action, ≤ 1000 chars) → `Restriction` |

## Moderator console API (role `moderator` or `admin`; the web console is `console/`)

`GET /admin/queue?priority=` → `{items, nextCursor, overdue}` (`overdue` = open reports past their deadline), `GET /admin/cases/{id}`, `POST /admin/cases/{id}/action` `{action:"dismiss"|"warn"|"limit"|"suspend"|"ban"|"remove_content", features?, days?, templateKey, note?, removeContent?}` → `{report:{id,status,decision}, restriction: Restriction|null}` (`templateKey` is needed for every action but `dismiss`; `limit` needs a feature and 1–30 days, `suspend` 1–365 days; `removeContent` also takes the content down; `remove_content` gives the author a 7-day `warning`; 409 `no_target_user`, 403 `forbidden` when the target is staff),
`GET /admin/appeals` → `{items:[{…, dueAt, overdue, canDecide}], nextCursor, overdue}`, `POST /admin/appeals/{id}` `{decision:"upheld"|"overturned", reply}`, `GET /admin/wordlist` → `{words, watch}` · `PUT /admin/wordlist` `{words, watch?}` → same (`words` are refused outright; a topic containing a `watch` word is posted `held` and enters the queue as a system report: dismissing it puts the topic live and tells the author, `remove_content` rejects it), `GET /admin/audit`.
Roles: a `moderator` works the queues, appeals and tickets and can read the word list. Only an `admin` can change the word list (`PUT /admin/wordlist`), read the audit log, refund a purchase, read or change limits and prices, and remove a club; a moderator gets 403 `forbidden` there. Every hour the server logs a warning with the number of overdue reports, appeals and grievances.
`GET /admin/tickets?kind=grievance|contact&status=open|closed` → `{items:[{id, ticket, kind, userId, subject, text, email, status, createdAt, dueAt, overdue, reply, repliedAt}], nextCursor, overdue}` (soonest deadline first) · `POST /admin/tickets/{id}/reply` `{text}` → closes the ticket and sends the person an `account` notice (target `ticket`); 409 `ticket_closed` if already answered.
`GET /admin/photos` → `{items:[{id, userId, nickname, purpose, url, createdAt}], nextCursor, waiting}` (photos the automated check held, oldest first) · `POST /admin/photos/{id}` `{decision:"approve"|"reject", reason?:"nudity"|"minor"|"violence"|"other"}` → `{id, status}`; `reason` is required to reject; the decision reaches the profile photo, profile picture or club cover that uses the upload and the owner gets a `moderation` notice; 409 `already_decided`.
`GET /admin/legal?status=open|done` → `{items:[LegalNotice], nextCursor, overdue}` (`status` defaults to `open`; open notices soonest deadline first, done ones most recently closed first) · `POST /admin/legal` `{reference, authority, summary, targetType?, targetId?, receivedAt?}` → `LegalNotice` (`dueAt` = `receivedAt` + `limits.legalNoticeHours`) · `POST /admin/legal/{id}/close` `{actionTaken, removeContent?}` → `LegalNotice`; `removeContent` takes down the content the notice points at (`topic`, `comment`, `message`, `club_message`, `photo`, `gift_note`), else 409 `nothing_to_remove`; 409 `already_closed`. `LegalNotice = {id, reference, authority, summary, targetType, targetId, receivedAt, dueAt, overdue, status:"open"|"done", actionTaken, closedAt}`. A notice never acts by itself; overdue notices are in the hourly warning. The audit log holds the reference, not the notice text.
`GET /admin/limits` (admin only) → `{items:[{key, value, default, stored}]}`: every limit with the value in force, the value the server started with (compiled default, then the `LIMITS_JSON` environment variable) and the value an admin stored (`null` when none) · `PUT /admin/limits` `{limits:{key: number|null}}` (admin only) → same; `null` clears a stored value. A stored change is in force at once on the server that took it and within a minute on any other; no restart is needed. 422 `validation` for an unknown key, a negative value or a fraction where a whole number is needed.
`GET /admin/prices` (admin only) → `{items:[{key, value, default, stored}]}` for the four price lists of `Config`: `promote`, `plusPlans`, `coinPacks`, `spendLimits` (`value` = the list in force, `default` = the compiled list, `stored` = an admin stored one) · `PUT /admin/prices` `{prices:{key: [rows]|null}}` (admin only) → same. A list is replaced whole; `null` puts the compiled list back. In force at once, like limits; past purchases are not changed. 422 `validation` for an unknown list, an empty list or more than 12 rows, an amount below 1, an unknown field, or a repeated product id (lower-case letters, digits, `_`, `.`). Audit action `prices.set`.
`GET /admin/clubs?status=active|deleting|removed&q=` → `{items:[{id, name, category, access, status, memberCount, leaderId, leaderNickname, openReports, upheldReports, liveRoom, createdAt, leaderActiveAt}], nextCursor}` (most open reports first) · `POST /admin/clubs/{id}/remove` `{reason}` (admin only) → `{id, status:"deleting"}`: the club leaves every list, its live room ends (`room.ended` reason `club_removed`), its open reports close and the leader gets a `moderation` notice with the reason.

## Realtime: `GET /v1/ws?token=<accessToken>`

Frames are `{"type": string, "data": object}` in both directions.

Client → server: `ping` · `presence.focus {screen}` · `typing {conversationId}` · `club.subscribe {clubId}` / `club.unsubscribe` · `topic.subscribe {topicId}` / `topic.unsubscribe`.

Server → client:

| Type | Data |
| --- | --- |
| `pong` | `{}` |
| `request.incoming` | `TalkRequest` |
| `request.updated` | `TalkRequest` (accepted carries `callId`; declined/expired/cancelled never carry a reason). After a block or a suspension it is only `{id, status}` |
| `call.ringing` | `{call: Call}` (Faves ring, Wake me up) |
| `call.updated` | `Call`. After a block or a suspension it is only `{id, status, endReason}`: merge it into the call, do not replace it |
| `call.video` | `{callId, action:"request"\|"accept"\|"decline"\|"off", fromUserId}` |
| `call.hold` | `{callId, fromUserId, held: boolean}` (the sender is on an ordinary phone call; their microphone is off until `held` is false) |
| `call.game` | `{callId, game: GameState\|null}` |
| `call.chat` | `{callId, fromUserId, text, at}` |
| `call.chat.kept` | `{callId, conversationId}` (sent when a call ends and its in-call chat was saved into the two people's chat, which happens only if they are chat contacts by then; otherwise the lines are dropped) |
| `call.gift` / `room.gift` | `{id, giftId, from: UserBrief, toUserId, note}` (`id` is the received gift, for `/gifts/received/{id}` and `gift_note` reports). `room.gift` goes to the room; `call.gift` goes to the two people for every other context, not only calls |
| `message.new` | `{conversation: Conversation, message: Message}` |
| `message.updated` | `Message` (status, reaction, deleted) |
| `conversation.updated` | `Conversation` |
| `typing` | `{conversationId, userId}` |
| `topic.new` | `{count}` (debounced “N new topics”) |
| `comment.new` / `comment.removed` | `Comment` / `{id, topicId}` (subscribed topics) |
| `club.message` / `club.message.removed` | `ClubMessage` / `{id, clubId}` (subscribed clubs). The event is the same for everyone, so `reactions[].mine` and `hidden` are always false in it: keep your own `mine` when it replaces a message |
| `room.updated` | `Room` |
| `room.chat` / `room.reaction` | `{roomId, from: UserBrief, text\|emoji, at}` |
| `room.ended` / `room.removed` | `{roomId, reason}`. `room.ended` reasons: `ended` (a moderator), `empty`, `no_moderator`, `inactive`, `max_duration`, `club_removed`. `room.removed` reasons: `removed` (by a moderator; cannot rejoin), `disconnected` (no audio connection; may rejoin) |
| `activity.new` | `Activity` |
| `badges` | `{home, clubs, chats, profile}` |
| `coins.updated` | `{balance}` |
| `restriction.applied` | `Restriction` |
| `presence` | `{userId, online, available, inCall}` (sent to people who are online and have the person in their Faves) |

## Implementation notes (as built)

Details the handlers settled that the tables above leave open. Keep this in step with the code.

**Reference keys** (`GET /meta`): report reasons `underage, sexual, harassment, threat, self_harm, scam, personal_data, impersonation, other` ·
compliment tags `great_listener, funny, kind, helped_language` · starter prompts `advice, language, chat, story, wake` ·
topic categories `chat, advice, language, stories, music, movies, sports, gaming, study, career, tech, relationships, wellness, food, travel, other` ·
club categories `languages, music, gaming, advice, tech, lifestyle, movies, sports, study, other`. `/meta` also returns `avatarShapes`.

**Crash reports.** `POST /crashes` (public, no token) `{message, stack?, fatal?, platform?, appVersion?}` → 204. The app sends an error nobody caught. The server keeps one row per kind of crash (same message at the same place) with a count; numbers and ids in the message are blanked. No user id and no address is stored. 422 `validation` for an empty message or a platform or version that is not a short plain token. `GET /admin/crashes` (staff) → `{items:[{id, message, stack, fatal, platform, appVersion, count, firstAt, lastAt}], nextCursor}`, most recently seen first. A crash not seen for 90 days is removed.

**Shared links.** Outside `/v1`, public, no token. The app shares `{shareBaseUrl}/t/{topicId}` and `{shareBaseUrl}/u/{userId}`; that host must send `/t/`, `/u/` and `/.well-known/` to this server. `GET /.well-known/apple-app-site-association` and `GET /.well-known/assetlinks.json` name the app (`APPLE_APP_ID`, `ANDROID_PACKAGE`, `ANDROID_CERT_SHA256`; empty lists when not set), so a phone with ShyPy opens the link in the app. `GET /t/{id}` and `GET /u/{id}` → an HTML page that offers the app and the store (404 for an id that is not a UUID). The page never shows the topic or the profile.

**Auth and account.** `expired_code` 410 · `wrong_code`, `unsupported_country` 422 · resend too soon = `resend_too_soon` 429 (`details.retryAt`; only the resend timer, not a lock) · too many wrong codes = `too_many_attempts` 429 (`details.retryAt`) ·
`wrong_step` 409 (`details.onboardingStep`) · `age_locked` 409 · `onboarding_required`, `account_inactive` 403 · `invalid_token` 401 · `too_large` 413.
`/bootstrap` adds `deletion: {scheduledFor} | null`; `me` is null until the profile step. Consent keys: `privacy_notice`, `community_rules` (required), `marketing`, `analytics`;
items carry `required`. `/settings/privacy` also carries `showState` and `acceptGifts`. Account `devices[].id` is the session id.

**Topics and calls.** `topic_closed`, `comments_off`, `nothing_to_undo`, `call_ended`, `call_not_active`, `call_too_short`, `already_rated`, `video_too_early`,
`no_video_request`, `no_game`, `no_game_invite`, `game_running` are all 409. `requests_off` is 409. `too_many_waiting` details `{limit}`.
`GET /talk-requests` and `GET /calls` return `{items, nextCursor: null}`; `GET /calls` includes calls that are still connecting or active.
Asking someone you already have a waiting request to returns that request. On accept, both people's other waiting requests become `cancelled`.
Wake me up: `POST /talk-requests` with `source:"wake"` and the due topic creates the call at once (`status:"accepted"`, `callId`) and rings the author.
`GameState.card` is null while invited. Top-level comments are newest first, replies oldest first. In-call chat, video, hold and game events go to both people, the sender included: the app ignores its own.
A block ends the call for the other person as `peer_hangup` (they are never told), in the event, in `GET /calls/{id}` and in the call history. A user row or card never carries a photo avatar that is in review or rejected: others get the illustration instead.

**Clubs, rooms, chats.** `ClubBrief.myStatus` may be `invited`. Voice message bodies must carry `durationSec` (whole seconds, 1 to the limit); stickers carry the sticker id in `text`.
**When a room closes by itself.** A room is active while at least one speaker is connected to its audio with the microphone on; the server asks the media server, it does not trust the app. With no open microphone for `limits.roomIdleSec` the room ends (`inactive`). Every room ends `limits.roomMaxSec` after it started, active or not (`max_duration`); the club may start a new one at once. `Room.closesAt` / `closeReason` give the earliest of these and of the no-moderator countdown; the app shows its countdown once `closesAt` is within `limits.roomCloseWarnSec`. `closesAt` changes only with `room.updated`. Ending a room also closes it on the media server.
`POST /rooms/{id}/action` returns `Room & {media?}` (media only when the caller's own role changed). `room.updated` goes to everyone present with `me: null`,
and to the affected person with `me` filled in (re-join for a new token). A club reaction re-sends `club.message`. `message.new` goes to the receiver only.
Codes: `not_eligible` 403 (`details.reason`: `account_age`, `rating`, `restricted`) · `banned`, `invite_only`, `muted` (`details.until`), `removed`, `messages_off`, `unavailable` 403 ·
`slow_mode` 429 (`details.retryInSec`) · `club_full`, `leader_must_transfer`, `admins_full`, `rooms_paused`, `room_exists` (`details.roomId`), `room_ended`, `room_full`,
`speakers_full`, `not_listener`, `not_speaker`, `not_invited`, `no_hand`, `request_pending`, `request_closed`, `too_late` 409.
`GET /conversations/{id}/messages` returns `nextCursor` as a message id to pass as `before`. `POST /conversations` accepts empty `text` to open an existing chat.

**Money and safety.** `receipt_used`, `gifts_off`, `gifts_paused`, `confirm_required` (`details.coins`), `already_appealed`, `case_closed`, `appeal_closed` 409 ·
`store_not_configured` 503 · `feature_off` 403 · `same_moderator` 403. `GET /plus` benefits use display strings (`{"key":"carouselCards","free":"50","plus":"Unlimited"}`).
`POST /plus/restore` → `{plan, restored}`. `PUT /coins/limit` returns the `GET /coins` object. `POST /livekit/webhook` (called by the LiveKit server, signed with the LiveKit API secret; 401 otherwise) → 204: `participant_joined`, `participant_left`, `participant_connection_aborted` and `room_finished` keep track of who has media, so a call whose app connection dropped is kept for up to `limits.mediaHoldSec` while LiveKit still has the person. `POST /admin/refunds {purchaseId}` → `{purchaseId, status, balance, paused}`. `POST /store/notifications/{platform}` (`ios`, `android`; no token: the store verifier checks the notice's own signature, 401 when it fails, 503 `store_not_configured` without a verifier) → 204. A refund notice reverses the purchase once, exactly like the admin refund; any other notice, or one about an unknown purchase, is acknowledged and ignored. Dev servers also accept platform `dev` with `{receipt}`.
`GET /restriction/{id}` (owner) backs the sticky moderation notice. A ban keeps sessions alive so the person can still delete the account, export data and manage a subscription.

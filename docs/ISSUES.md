# ShyPy issues

Every known gap between the code and the PRD, in priority order. Audit of 2026-12-26, commit `0054b6b`.
Overall status is in [STATUS.md](STATUS.md); the sprint order is in [SPRINTS.md](SPRINTS.md).

## How to use this file

- **Work top down by priority, not by feature.** A screen is usable once its P0 and P1 issues are closed. Leave its
  P2 issues for later; do not hold a screen back to clear them.
- **One issue, one change.** Each row is written to be fixed and verified on its own.
- **Closing an issue:** fix, add a test, run `/verify`, then delete the row and tick the task in SPRINTS.md.
- **New issue:** add a row under the right priority with the next free number. Never reuse a number.

| Priority | Meaning | Count |
| --- | --- | --- |
| P0 | Breaks a product rule (privacy, safety, 18+) or security. Fix before any outside user | 10 |
| P1 | Release 1 (Talk) cannot go to a closed beta without it | 24 |
| P2 | Works, but wrong or incomplete. Fix before public launch | 41 |
| Clubs | Only matters when `FEATURE_CLUBS` is turned on (Release 2) | 13 |
| Money | Only matters when `FEATURE_MONEY` is turned on (Release 3) | 9 |
| Deferred | Parked by the owner on 2026-12-26: video calls and SMS verification | 8 |

**Checked:** `yes` = I read the code and confirmed it. `review` = found by a spec review of the code and not
re-checked by a second read. Nothing here was found by running the app on a device.

**Size:** S = under a day, M = one to three days, L = a week or more.

## P0: rule or security breaches

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 001 | P2 | A private profile is locked only in the app. The server still returns bio, photos, interests, gifts and compliments, and the user's topics and clubs endpoints stay open | `backend/internal/account/profile.go:165` | When `PrivateProfile` is true and the viewer is not the owner, return only the brief; apply the same check to user topics and clubs | M | yes |
| 002 | M2 | A photo whose check result is "in review" is still delivered in chat; only "rejected" is stopped. In production, with no moderation provider, every photo is "in review" | `backend/internal/community/clubchat.go:210` | Deliver only status `ok`; show the sender "in review" | S | yes |
| 003 | C4 | Ending a call (hang-up, block, moderation) changes the database and sends a socket event but never closes the media room. A modified client keeps audio until its token expires | `backend/internal/core/media.go`, `backend/internal/talk/calls.go` | Add a LiveKit server client behind an interface; delete the room when a call ends | M | yes |
| 004 | R1 | The app's fallback reason list sends `spam`; the server only accepts `scam`, so that report is rejected. The string key is also `reason.spam`, so the label falls back to English | `mobile/src/features/safety/ReportSheet.tsx:20`, `mobile/src/i18n/{en,hi}/safety.json` | Rename to `scam` in the list and both string files | S | yes |
| 005 | M1 | Reporting from a chat request card sends the conversation ID as a message ID when there is no last message; the server answers 404 | `mobile/src/app/(tabs)/chats.tsx:165` | Report the user (or the conversation) when there is no message | S | yes |
| 006 | M1 | The chat request card has Report but no Block | `mobile/src/features/chats/ConversationRow.tsx:124` | Add a separate Block action | S | review |
| 007 | all | Outside dev the server starts with the default `JWT_SECRET`, LiveKit key and secret, and CORS `*` if they are unset. Only `DATABASE_URL` is checked | `backend/internal/config/config.go:167`, `backend/cmd/api/main.go:45` | Refuse to start outside dev when any of these is a default | S | yes |
| 008 | O4 | After an under-18 result the "ShyPy is for adults" screen is local state only. After a restart the user lands on Welcome, and signing in again shows "Couldn't send the code" instead of the adults-only screen | `mobile/src/app/(onboarding)/age.tsx:67`, `code.tsx:84`, `welcome.tsx:123` | Handle the `underage` error code on Welcome and Code by routing to the closed screen | S | review |
| 009 | O4 | Birth date is stored as a plain `date` column; the PRD asks for it to be encrypted | `backend/internal/db` `0001_init.sql:11` | Encrypt at rest with a key from config; keep a derived "adult" flag for queries | M | yes |
| 010 | P9 | Account deletion does not require a fresh sign-in on the server; the "sign in again" step exists only in the app | `backend/internal/account/account.go:267` | Require a recent-auth proof (fresh code or OAuth token) on the delete endpoint | M | yes |

## P1: blocks the Release 1 closed beta

### Devices and voice

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 011 | all | The app has never run on a phone or emulator. There is no `eas.json` | `mobile/` | Add `eas.json`; make Android and iOS development builds; walk every Release 1 screen | M | yes |
| 012 | C3, C4 | No call has been placed through a LiveKit server | `mobile/src/voice/livekit.ts` | Run a LiveKit server; place a two-phone call; fix what breaks | M | review |
| 013 | C4 | Android has no foreground service, so audio is likely to stop when the screen locks or the app is in the background | `mobile/app.json` | Add the foreground service and notification; test locked on both platforms | M | review |
| 014 | C4 | No handling for a phone call arriving during a ShyPy call ("on hold" state) | `mobile/src/features/calls/callManager.ts` | Listen for audio interruptions; show "on hold"; resume after | M | review |
| 015 | C4 | Call liveness is judged from the app WebSocket only. If the socket drops while media is fine, the server ends the call | `backend/internal/talk/jobs.go:168` | Take participant state from LiveKit webhooks as well | M | review |
| 016 | H3 | Wake me up: the server handles `source: "wake"`, but the app never sends it, so the author is never rung | `mobile/src/features/home/TopicCard.tsx:107` | Send `wake` for a due wake topic | S | yes |
| 017 | H7 | The app never sends `presence.focus`. A user waiting on the Carousel drops out of other decks after 5 minutes and is switched off after 30 | `mobile/src/realtime/socket.ts`, `backend/internal/talk/jobs.go:19` | Send the frame while the app is in the foreground | S | yes |

### Sign-in and notifications

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 018 | O2 | With SMS deferred there is no working sign-in outside dev. Google and Apple buttons throw `oauth_unavailable` in a release build | `mobile/src/features/onboarding/oauth.ts:30` | Wire the Google and Apple SDKs; set `GOOGLE_CLIENT_IDS` and `APPLE_CLIENT_IDS`; hide phone sign-in while SMS is deferred | M | review |
| 019 | O3 | Outside dev the code sender logs a warning and reports success, so the user waits for a code that was never sent | `backend/internal/account/auth.go:28` | Return an error when no sender is configured; add an email sender if email codes are kept | S | review |
| 020 | P8 | The app never registers a device or push token, so no push can be delivered and the active-devices list has blank rows | `mobile/src/api/settings.ts`, `backend/internal/account/account.go:46` | Fetch the token after the permission step; call `POST /devices` | M | yes |
| 021 | all | No push provider: `core.App.Push` only logs | `backend/internal/core/app.go:39` | FCM and APNs sender | M | review |
| 022 | C3 | Incoming calls ring only inside the open app. No CallKit or Android telecom screen for calls between Faves | `mobile/src/features/calls/IncomingCallOverlay.tsx:2` | Add the native call screen and VoIP push | L | review |
| 023 | O1, O2, O5 | Terms, Privacy, guidelines and store links are placeholders | `mobile/src/features/onboarding/links.ts` | Publish the pages; set the real URLs | S | review |

### Moderation and compliance

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 024 | console | The moderator console has an API but no web front end. The PRD puts it in Release 1 | `backend/internal/safety/admin.go` | Web app: queue, case view, actions, appeals, word list, audit log | L | review |
| 025 | O6, P3 | No photo check and no way to release a photo held "in review": in production every photo stays hidden for good | `backend/internal/core/moderation.go:106` | Moderation provider behind `CheckImage`, plus an approve/reject endpoint and console queue | L | yes |
| 026 | P6 | Grievance tickets are written and never read: no staff view, no 7-day timer, no reply. Officer details are placeholders | `backend/internal/account/meta.go:155` | Ticket queue in the console; real officer details | M | review |
| 027 | P9 | "Download my data" tells the user the export is queued, but the exporter only logs a line | `backend/internal/account/account.go:29` | Build the archive and deliver a download link | M | yes |
| 028 | O4 | No platform age signal, and no extra verification when signals disagree or a user is reported as underage. Needs the owner's choice of provider | `backend/internal/account/onboarding.go:52` | Decide the provider, then add the verification step | L | review |

### Infrastructure

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 029 | all | All `FEATURE_*` flags default to on, so Clubs, Money, Video and Games ship in Release 1 unless set. `FEATURE_CLUBS` is not checked on the server and the Clubs tab stays | `backend/internal/config/config.go:179` | Default later releases to off; enforce Clubs on the server; hide the tab | S | yes |
| 030 | all | No Dockerfile and no deployment | `backend/` | Dockerfile; deploy API, PostgreSQL and LiveKit in an Indian region | M | review |
| 031 | all | Uploads are written to local disk | `backend/internal/account/uploads.go` | Storage interface with an object-storage implementation and CDN URLs | M | review |
| 032 | all | No CI | repo root | Workflow running `go vet`, `go test`, `tsc`, lint and `npm run e2e` | S | review |
| 033 | all | No general rate limiter (only sign-in code limits and daily counters); health check does not test the database | `backend/internal/httpx`, `backend/cmd/api/main.go:69` | Per-IP and per-user limiter; ping the database in health | M | review |
| 034 | all | No crash reporting and no analytics; none of the PRD events are emitted, so the 90-day goals cannot be measured | `mobile/src`, `backend/internal` | Crash reporter; event pipeline that honours the analytics consent and carries no message or topic text | M | yes |

## P2: fix before public launch

### Home and onboarding

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 035 | H1 | The "new topics" count ignores the active tab and filters, so the pill can announce topics the list will not show | `backend/internal/talk/feed.go:226` | Accept the same filter parameters as the feed | S | yes |
| 036 | H2 | The live result count on Apply is always for the For You tab | `mobile/src/app/filters.tsx:65` | Pass the current tab | S | review |
| 037 | H3 | A topic can never be "held for review"; the server only passes or rejects, so the app's held state is unreachable | `backend/internal/core/moderation.go:65` | Add a held outcome for borderline text and a review path | M | yes |
| 038 | H3 | The text safety check is a few patterns and a 7-word list | `backend/internal/core/moderation.go:25` | Fuller English and Hindi lists, or a provider | M | review |
| 039 | H7 | The "nobody left" state has no "widen filters" option | `mobile/src/app/(tabs)/carousel.tsx:309` | Add it | S | review |
| 040 | H1, H4, P1, P2 | Share sends an app-scheme link or `shypy.in/u/<id>` with nothing behind it | `mobile/src/features/home/helpers.ts:55`, `mobile/src/features/profile/ProfileParts.tsx:289` | Universal and app links on the domain | M | review |
| 041 | H3 | "x of 5 free topics used" is counted on the device from one page and local midnight | `mobile/src/app/topic/new.tsx:82` | Read the count from the server | S | review |
| 042 | O3 | The resend cooldown comes back as `too_many_attempts`, which the app shows as "Too many wrong codes" and treats as a lock | `mobile/src/app/(onboarding)/code.tsx:72`, `backend/internal/account/auth.go:147` | Give the cooldown its own error code and message | S | review |
| 043 | O6 | A rejected photo carries no reason from the server, so the app always shows its default text | `backend/internal/account/uploads.go:99` | Return a reason code | S | review |
| 044 | O7 | Interest, group and state names come from the server in English only | `backend/internal/account/meta.go:53` | Send keys and translate in the app, or send both languages | M | review |

### Calls

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 045 | C2 | When another request is accepted, the requester's bar disappears with no "busy" message | `mobile/src/features/calls/useCallRealtime.ts:55` | Show a message for the cancelled state | S | review |
| 046 | C2 | Push is sent for the first request only; the rest are not grouped | `backend/internal/talk/requests.go:271` | Grouped follow-up push (after 021) | S | review |
| 047 | C4 | In-call chat is always discarded; it should carry over when both people become chat contacts | `mobile/src/features/calls/callManager.ts:476`, `backend/internal/talk/calls.go:557` | Save the chat into the conversation on mutual contact | M | review |
| 048 | C4 | Switching between Wi-Fi and mobile data is untested and left to LiveKit's reconnect | `mobile/src/voice/livekit.ts` | Test on device; tune reconnect windows | S | review |
| 049 | C6 | Game card text is English literals in Go | `backend/internal/talk/games.go:153` | Add Hindi | S | review |
| 050 | C7 | Ratings from coordinated groups are not down-weighted; only serial 1-star raters are | `backend/internal/talk/calls.go:618` | Add group detection | M | review |
| 051 | C8 | No swipe to delete (menu and long-press only) | `mobile/src/app/call/history.tsx:117` | Add the swipe action | S | review |
| 052 | C8 | The 30-day report window is a literal in the app | `mobile/src/app/call/history.tsx:18` | Read it from config; enforce on the server | S | review |

### Chats and activity

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 053 | M2, K2 | Voice note length is checked only when the app sends `durationSec`; the club composer never sends it | `backend/internal/community/clubchat.go:244`, `mobile/src/features/clubs/ClubChat.tsx:320` | Require the field for voice, or measure the file on the server | S | yes |
| 054 | M2 | Search filters only the messages already loaded on the device | `mobile/src/app/chat/[id].tsx:218` | Server search endpoint | M | review |
| 055 | M1 | No swipe for Pin, Mute and Delete (long-press sheet only) | `mobile/src/app/(tabs)/chats.tsx:155` | Add swipe actions | S | review |
| 056 | M3 | Only one of three moderation notices is sticky; "Mark all as read" clears the others | `backend/internal/safety/admin.go:631`, `backend/internal/community/members.go:288` | Set `Sticky` on all moderation notices | S | yes |
| 057 | M3 | Activity text is built on the server in English only | `backend/internal/talk/topics.go:426`, `comments.go:200` | Use the two-language `pick` helper everywhere | M | review |
| 058 | M3 | Grouped likes name only the latest liker; the app ignores `actorCount` | `mobile/src/app/activity.tsx:83` | Show "and N others" | S | review |
| 059 | M3 | Some notices have no target, so a tap only marks them read | `backend/internal/safety/admin.go:512`, `backend/internal/community/clubs.go:600` | Give every notice a target | S | review |

### Profile, settings and safety

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 060 | P6 | "Archived and cleared chats" opens an information dialog; there is no list | `mobile/src/app/settings/index.tsx:61` | Build the list | M | review |
| 061 | P6 | Consent titles and descriptions are English literals from the server | `backend/internal/account/settings.go:285` | Add Hindi | S | review |
| 062 | P8 | Quiet hours drop every push; it is not confirmed that a Wake me up call still rings | `backend/internal/core/notify.go:120` | Add the bypass and a test | S | review |
| 063 | P9 | Sign-in methods can be viewed but not changed | `mobile/src/app/settings/account.tsx:101` | Add link and unlink | M | review |
| 064 | R1 | A photo or a gift note cannot be reported from any screen, though the server supports both | `mobile/src/state/ui.ts:13` | Add the entry points | S | review |
| 065 | R3 | The 3-day appeal decision is text only; nothing enforces or alerts on it | `backend/internal/safety/admin.go` | Due time on appeals and an overdue alert | S | review |
| 066 | console | `moderator` and `admin` roles have identical access | `backend/internal/core/app.go:149` | Split the permissions | S | review |
| 067 | safety | Ban-evasion check matches on push token and model, which the app never sends (works after 020) | `backend/internal/safety/restrictions.go:151` | Verify after 020 | S | review |
| 068 | safety | Behaviour signals (short calls, decline rate, copy-paste) and coordinated-report detection are absent | `backend/internal/safety` | Add the signals and a job | L | review |
| 069 | safety | No court-order queue (3-hour deadline) and no overdue alerts for the report deadlines | `backend/internal/safety/reports.go` | Add both | M | review |
| 070 | India | No one-year retention rule in code; devices, sessions and most content are erased on deletion | `backend/internal/account/jobs.go` | Keep what the law requires for a year, then erase | M | review |
| 071 | India | Two different helpline lists, both marked unverified | `backend/internal/account/meta.go`, `backend/internal/safety/reports.go` | One verified list | S | review |
| 072 | India | No breach and incident plan | — | Write it (document) | S | review |

### Across the app

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 073 | all | Limits that are literals instead of config: search (2 characters, 300 ms, recents, trending), first-message length 500, languages max 5, wish list 20 | `mobile/src/app/search.tsx:21`, `backend/internal/talk/register.go:29`, `backend/internal/account/me.go:24` | Move to `backend/internal/config`; read from bootstrap | M | review |
| 074 | all | Limits and prices are compiled into the server, so a change needs a deploy | `backend/internal/config/config.go` | Remote config store | M | review |
| 075 | all | The 10-second slow-loading retry is copied in four places and missing on several screens | `mobile/src/features/*`, `mobile/src/app/call/history.tsx` | One hook in `mobile/src/ui`, used everywhere | S | review |

## Clubs (Release 2): fix before `FEATURE_CLUBS` is turned on

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 076 | K4 | A speaker muted by a moderator can unmute at once; `unmute` has no moderator-mute check | `backend/internal/community/rooms.go:672` | Record who muted; refuse self-unmute after a moderator mute | S | yes |
| 077 | K4 | Mute, move to listeners and remove change the database only. The speaker's media token stays valid for an hour, so their audio continues | `backend/internal/community/rooms.go:746` | Revoke publish or eject through the LiveKit server client from 003 | M | yes |
| 078 | K4 | No minimised room; leaving the screen leaves the room | `mobile/src/app/room/[id].tsx:146` | Room bar like the mini call bar | M | review |
| 079 | K2 | The composer's gift button is off; a gift sent from a message menu is not tied to the club | `mobile/src/features/clubs/ClubChat.tsx:317` | Enable it with the club context | S | review |
| 080 | K6 | Banning from the reports queue uses a fixed reason, and the banned member sees no reason or appeal route on the club page | `backend/internal/community/clubreports.go:166`, `mobile/src/app/club/[id]/index.tsx:168` | Ask for a reason; show it with the appeal link | S | review |
| 081 | K1 | Ranking ignores the club's recent moderation record | `backend/internal/community/clubs.go:192` | Add it to the ordering | S | review |
| 082 | K1 | A full club shows "Full" only after a join attempt fails | `mobile/src/features/clubs/data.ts:74` | Add `full` to the club brief | S | review |
| 083 | K5 | An inactive leader is replaced automatically; the PRD says leadership is offered | `backend/internal/community/jobs.go:90` | Offer and accept step | M | yes |
| 084 | K2–K6 | Club limits are literals, and the room title limit is 80 on the server and 60 in the app | `backend/internal/community/register.go:21`, `mobile/src/app/club/[id]/index.tsx:35` | Move to config; one value | S | review |
| 085 | K2–K6 | Club notifications, errors and preset rules are English only | `backend/internal/community/rooms.go:463`, `clubs.go:253` | Add Hindi | M | review |
| 086 | console | No club oversight in the moderator API | `backend/internal/safety/admin.go` | Add endpoints and console views | M | review |
| 087 | tests | `npm run e2e` does not touch clubs, club chat or rooms | `tools/e2e.mjs` | Extend it | M | review |
| 088 | K4 | A room with several speakers has never run on devices | — | Device test | S | review |

## Money (Release 3): fix before `FEATURE_MONEY` is turned on

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 089 | S3, H5 | The idempotency key is optional on gift and promote; without it the spend is not idempotent | `backend/internal/money/register.go:69`, `gifts.go:118` | Reject a spend that has no key | S | yes |
| 090 | H5 | The app promises an automatic refund for an undelivered promotion; no code issues one | `backend/internal/core/coins.go:20` | Job that writes a `promo_refund` ledger entry | M | yes |
| 091 | S1, S2 | No store billing: the app always sends platform `dev`, and the server rejects every iOS and Android receipt | `mobile/src/features/money/store.ts:67`, `backend/internal/money/store.go:36` | Billing SDK; App Store and Google Play verifiers | L | yes |
| 092 | S1 | Restore purchases sends an empty receipt list, so it can never restore | `mobile/src/features/money/store.ts:89` | Send the store's receipts (after 091) | S | yes |
| 093 | S1, S2 | Pending and cancelled states exist in the UI but are never returned | `mobile/src/features/money/store.ts:63` | Map the SDK results (after 091) | S | review |
| 094 | S2 | Refunds are manual only; no store refund notifications | `backend/internal/money/coins.go:175` | Webhook that appends a reversing ledger entry | M | review |
| 095 | S1 | Prices are rupees from server config, not store prices in local currency | `mobile/src/app/plus.tsx:49` | Show store prices (after 091) | S | review |
| 096 | S1, S3 | Scam threshold, grace days and spending-limit choices are literals | `backend/internal/money/register.go:19`, `mobile/src/app/coins.tsx:22` | Move to config | S | yes |
| 097 | tests | `npm run e2e` does not touch Plus, promote or refunds | `tools/e2e.mjs` | Extend it | M | review |

## Deferred by the owner (2026-12-26)

Not to be worked on until the owner reopens them. Keep `FEATURE_VIDEO` off (issue 029) and phone sign-in hidden
(issue 018) while these are parked.

### Video calls (C5)

| # | Issue | Where | Size |
| --- | --- | --- | --- |
| 098 | Filters and masks: the button shows "coming soon"; no camera preview effects | `mobile/src/features/calls/VideoStage.tsx:103` | L |
| 099 | Screenshots are not blocked and video is not hidden in the app switcher | `mobile/src/features/calls` | M |
| 100 | Video does not drop to voice on a weak network; it only shows a "paused" pill | `mobile/src/features/calls/callManager.ts:169` | M |
| 101 | Video has never run on a device or through LiveKit | — | M |

### SMS verification (O3)

| # | Issue | Where | Size |
| --- | --- | --- | --- |
| 102 | No SMS provider behind the `Sender` interface | `backend/internal/account/auth.go:23` | M |
| 103 | DLT registration for India (owner, long lead time) | — | — |
| 104 | Country code is a fixed +91 label, not a picker | `mobile/src/app/(onboarding)/code.tsx:165` | S |
| 105 | The lock message hard-codes "30 minutes" in both languages | `mobile/src/i18n/{en,hi}/onboarding.json` | S |

## Not yet audited

These were not checked, so they may hold more issues: `docs/api.md` against the handlers; Hindi and English string
files key by key (key counts match); layouts at 200% text and with a screen reader; anything that only shows up
on a real device.

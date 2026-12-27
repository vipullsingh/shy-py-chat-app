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
| P0 | Breaks a product rule (privacy, safety, 18+) or security. Fix before any outside user | 0 |
| P1 | Release 1 (Talk) cannot go to a closed beta without it | 17 |
| P2 | Works, but wrong or incomplete. Fix before public launch | 6 |
| Clubs | Only matters when `FEATURE_CLUBS` is turned on (Release 2) | 1 |
| Money | Only matters when `FEATURE_MONEY` is turned on (Release 3) | 5 |
| Deferred | Parked by the owner on 2026-12-26: video calls and SMS verification | 8 |

**Written but not proven against the real service** (each is noted in its row): LiveKit publish control, room
close and the webhook (012, 015), the S3 store (031), device and push-token registration (020), the store refund
webhook (094), and the minimised room bar on a device (088). The Hindi strings and the Hindi word lists were not
reviewed by a native speaker, and the one-year retention rule needs the lawyer's confirmation the PRD asks for.

**Checked:** `yes` = I read the code and confirmed it. `review` = found by a spec review of the code and not
re-checked by a second read. Nothing here was found by running the app on a device.

**Size:** S = under a day, M = one to three days, L = a week or more.

## P0: rule or security breaches

None open. Nine were fixed on 2026-12-26 (private profile, in-review photos, media room left open, report reason,
chat-list report, Block on request cards, production config, under-18 sign-in, deletion re-auth). The tenth, birth
date encryption, was settled by the owner the same day: encrypt at the host, not in code; it is now part of issue 030.


## P1: blocks the Release 1 closed beta

Six were fixed on 2026-12-26: Wake me up ringing the author, Carousel presence, the unconfigured code sender
reporting failure, later releases off outside dev (Clubs enforced on the server), CI, and request limits with a
database health check. A second batch the same day added the data export archive, the grievance ticket queue and
reply, analytics and the moderator web console (`console/`). What is left needs an outside account, a real device or hosting.

### Devices and voice

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 011 | all | The app has never run on a phone or emulator. There is no `eas.json` | `mobile/` | Add `eas.json`; make Android and iOS development builds; walk every Release 1 screen | M | yes |
| 012 | C3, C4 | No call has been placed through a LiveKit server | `mobile/src/voice/livekit.ts` | Run a LiveKit server; place a two-phone call; fix what breaks. Also confirm the server's room close on call end (`core.App.CloseRoom`), which has only run against a test stand-in | M | review |
| 013 | C4 | Android has no foreground service, so audio is likely to stop when the screen locks or the app is in the background | `mobile/app.json` | Add the foreground service and notification; test locked on both platforms | M | review |
| 014 | C4 | No handling for a phone call arriving during a ShyPy call ("on hold" state) | `mobile/src/features/calls/callManager.ts` | Listen for audio interruptions; show "on hold"; resume after | M | review |
| 015 | C4 | The server now keeps a call alive while LiveKit reports the person connected (`POST /v1/livekit/webhook`), but no LiveKit server is configured to send webhooks, and the receiver was written from LiveKit's published format, not run against a real server | `backend/internal/core/mediahook.go`, `backend/internal/talk/jobs.go` | Set the webhook URL and API key in the LiveKit server config; drop the app connection mid-call on a device and check the call survives | S | yes |

### Sign-in and notifications

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 018 | O2 | With SMS deferred there is no working sign-in outside dev. Google and Apple buttons throw `oauth_unavailable` in a release build | `mobile/src/features/onboarding/oauth.ts:30` | Wire the Google and Apple SDKs; set `GOOGLE_CLIENT_IDS` and `APPLE_CLIENT_IDS`; hide phone sign-in while SMS is deferred. Email codes also need a sender: without one the server now answers `send_failed`. Deleting an account now needs a fresh sign-in, so Google and Apple accounts cannot delete until this is done | M | review |
| 020 | P8 | The app now registers the device and its native push token (APNs or FCM), but no push provider is wired, so nothing is delivered yet; registration is untested on a real phone | `mobile/src/lib/device.ts`, `backend/internal/core/app.go:40` | Wire APNs/FCM behind `App.Push` (issue 021), then check a push arrives on both platforms | S | yes |
| 021 | all | No push provider: `core.App.Push` only logs | `backend/internal/core/app.go:39` | FCM and APNs sender | M | review |
| 022 | C3 | Incoming calls ring only inside the open app. No CallKit or Android telecom screen for calls between Faves | `mobile/src/features/calls/IncomingCallOverlay.tsx:2` | Add the native call screen and VoIP push | L | review |
| 023 | O1, O2, O5 | Terms, Privacy, guidelines and store links are placeholders | `mobile/src/features/onboarding/links.ts` | Publish the pages; set the real URLs | S | review |

### Moderation and compliance

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 024 | console | The console (`console/`) is built but not hosted. It now has the legal-notice, photo review and club pages | `console/` | Host it behind staff-only access with its origin in `CORS_ORIGINS` | S | yes |
| 025 | O6, P3 | No automated photo check: in production every photo is held until a moderator approves it in the console (Photo review), so the queue grows with every upload | `backend/internal/core/moderation.go:106` | Moderation provider behind `CheckImage`, so only doubtful photos reach the queue | M | yes |
| 026 | P6 | Grievance Officer details are placeholders (env-driven). The queue, 7-day deadline, reply, console view and the person's "My requests" screen are done | `backend/internal/account/meta.go:155` | Set the real officer name, email and address | S | yes |
| 028 | O4 | No platform age signal, and no extra verification when signals disagree or a user is reported as underage. Needs the owner's choice of provider | `backend/internal/account/onboarding.go:52` | Decide the provider, then add the verification step | L | review |

### Infrastructure

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 030 | all | `backend/Dockerfile` exists but the image has not been built or run (the Linux build of the binary was checked); nothing is deployed | `backend/` | Build and run the image; deploy API, PostgreSQL and LiveKit in an Indian region. The database and its backups must be encrypted at rest: this is how birth dates and other personal data are encrypted (owner decision, 2026-12-26) | M | review |
| 031 | all | Uploads still go to local disk by default. An S3-compatible store is built (`STORAGE=s3`) but has never been run against a real bucket, and data exports are still on disk | `backend/internal/account/storage.go`, `backend/internal/account/export.go` | Create the bucket and CDN, set the `S3_*` and `MEDIA_BASE_URL` variables, upload and delete once for real; move exports to the same store | S | yes |
| 034 | all | No crash reporting. Analytics is done: the server records the PRD events for people who gave the analytics consent. `welcome_view` is not recorded (nobody is signed in), and the consent is off by default, so volumes will be low until people opt in | `mobile/src` | Crash reporter (needs a provider); decide how the consent is offered | M | yes |

## P2: fix before public launch

Fourteen were fixed on 2026-12-26: feed counts that ignored the tab and filters (035, 036), the free-topic count
(041), the resend cooldown shown as a lock (042), photo rejection reasons (043), the missing busy message (045), the
call report window (052), voice note length (053), sticky moderation notices (056), Activity text in Hindi and
"and N others" (057, 058), notices without a target (059), consent text in Hindi (061) and the quiet-hours check for
calls (062). None of the app-side changes has been checked on a device.

Six more followed the same day: topics held for review with a release path (037), chat search on the server (054),
overdue counts and an hourly alert for appeals, reports and grievances (065), separate moderator and admin
permissions (066), the breach and incident plan in `docs/INCIDENT_PLAN.md` (072) and one slow-loading hook (075).

Seven more followed: interest, group, state and category names in Hindi (044), game cards in Hindi (049), swipe
actions on call history and the chat list (051, 055), the removed-chats list with "Put back" (060), reporting a
profile photo or a gift note (064) and search, first-message, language and wish-list limits in config (073). The
Hindi wording is mine and needs a Hindi speaker's review; none of the app changes has been checked on a device.

### Home and onboarding

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 039 | H7 | The PRD asks for a "widen filters" option in the "nobody left" state, but the Carousel has no filters (the H2 filters apply to the feed only) | `mobile/src/app/(tabs)/carousel.tsx:309`, `docs/screens/H7.md` | Owner decision: give the Carousel filters, or drop the option from the PRD | S | yes |
| 040 | H1, H4, P1, P2 | Share sends an app-scheme link or `shypy.in/u/<id>` with nothing behind it | `mobile/src/features/home/helpers.ts:55`, `mobile/src/features/profile/ProfileParts.tsx:289` | Universal and app links on the domain | M | review |

### Calls

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 048 | C4 | Switching between Wi-Fi and mobile data is untested and left to LiveKit's reconnect | `mobile/src/voice/livekit.ts` | Test on device; tune reconnect windows | S | review |

### Profile, settings and safety

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 067 | safety | Ban-evasion check matches on push token and model, which the app never sends (works after 020) | `backend/internal/safety/restrictions.go:151` | Verify after 020 | S | review |
| 071 | India | The helpline numbers are unverified. There is now one list, used by both the report flow and the help screens | `backend/internal/core/moderation.go` | Verify each number before every release | S | yes |

### Across the app

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 074 | all | Limits can now be changed without a build (`LIMITS_JSON`, or stored by an admin from the console), but only at a restart, and prices (coin packs, Plus plans, promotion) are still compiled in | `backend/internal/config/overrides.go`, `backend/internal/config/config.go` | Read limits through an atomic pointer for live reload; move prices to the same store | M | yes |

## Clubs (Release 2): fix before `FEATURE_CLUBS` is turned on

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 088 | K4 | A room with several speakers has never run on devices | — | Device test | S | review |

## Money (Release 3): fix before `FEATURE_MONEY` is turned on

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 091 | S1, S2 | No store billing: the app always sends platform `dev`, and the server rejects every iOS and Android receipt | `mobile/src/features/money/store.ts:67`, `backend/internal/money/store.go:36` | Billing SDK; App Store and Google Play verifiers | L | yes |
| 092 | S1 | Restore purchases sends an empty receipt list, so it can never restore | `mobile/src/features/money/store.ts:89` | Send the store's receipts (after 091) | S | yes |
| 093 | S1, S2 | Pending and cancelled states exist in the UI but are never returned | `mobile/src/features/money/store.ts:63` | Map the SDK results (after 091) | S | review |
| 094 | S2 | The store refund webhook exists (`POST /store/notifications/{platform}`) and reverses a purchase once, but no verifier can read real App Store or Google Play notices yet | `backend/internal/money/store.go` (`RefundNotifier`) | Implement `ParseRefund` in the store verifier (with 091) and register the URL with both stores | S | yes |
| 095 | S1 | Prices are rupees from server config, not store prices in local currency | `mobile/src/app/plus.tsx:49` | Show store prices (after 091) | S | review |

## Deferred by the owner (2026-12-26)

Not to be worked on until the owner reopens them. `FEATURE_VIDEO` is off outside dev unless set; keep phone sign-in hidden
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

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
| P2 | Works, but wrong or incomplete. Fix before public launch | 11 |
| Clubs | Only matters when `FEATURE_CLUBS` is turned on (Release 2) | 1 |
| Money | Only matters when `FEATURE_MONEY` is turned on (Release 3) | 5 |
| Deferred | Parked by the owner on 2026-12-26: video calls and SMS verification | 8 |

**Written but not proven against the real service** (each is noted in its row): LiveKit publish control, room
close and the webhook (012, 015), the Android call service and "on hold" (013, 014), Google and Apple sign-in and
email codes (018), device and push-token registration and the FCM and APNs senders (020, 021), the S3 store and
the private export bucket (031), shared links (040), the store refund webhook (094), and the minimised room bar on
a device (088). The Hindi strings and the Hindi word lists were not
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
reply, analytics and the moderator web console (`console/`). On 2026-12-27 the code half of several rows was
written (build profiles, the Android call service, "on hold", sign-in SDKs, email codes, push senders, the private
export bucket); each row says what was built and what is still unproven. What is left needs an outside account, a
real device or hosting.

### Devices and voice

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 011 | all | `mobile/eas.json` now has development, preview and production profiles, and `expo-dev-client` is installed. A local Android debug build (`expo prebuild` + Gradle) was made on 2026-12-27: every module, including the new ones, compiled and the manifest merged, but the app's C++ step failed on Windows' 260-character path limit (a generated path under react-native-gesture-handler), so no APK was produced on this machine. Turning on Windows long paths, or building on EAS (Linux), avoids it. No build has been installed on a phone, and no iOS build exists | `mobile/eas.json`, `mobile/app.config.js` | Make the EAS development builds (needs the developer accounts); install on test phones; walk every Release 1 screen | M | yes |
| 012 | C3, C4 | The server side was run against a real LiveKit server (1.14.1, on this machine, 2026-12-27): our tokens are accepted, turning a person's microphone off and on, removing a person, closing the room, and the signed webhooks all work (`TestAgainstLiveKitServer`, skipped unless `LIVEKIT_LIVE_URL` is set). The app has still not carried audio between two phones through LiveKit | `mobile/src/voice/livekit.ts`, `backend/internal/core/livekit_live_test.go` | Install a development build on two phones (011); place a call through a LiveKit server; fix what breaks | M | review |
| 013 | C4 | A foreground service (type microphone, with an ongoing notification) now starts when a call or live room connects and stops when it ends. It is written and compiled, not run on a device with the screen locked. A room listener who never granted the microphone gets no service, so their audio may stop in the background | `mobile/modules/call-service/`, `mobile/src/voice/callService.native.ts` | Test locked and in the background on both platforms; decide what a listener without microphone permission needs | S | yes |
| 014 | C4 | When the person takes an ordinary phone call the ShyPy call shows "On hold", the microphone is turned off, the other person sees "on hold" (`POST /calls/{id}/hold`, `call.hold`), and it comes back as it was when the phone call ends. The server part is tested. Android reads the system audio mode (no extra permission) and compiled, but has not run on a device. The iOS part (CXCallObserver) is written but has never been compiled | `mobile/modules/call-service/`, `mobile/src/features/calls/callManager.ts` | Test on an Android phone; build and test on an iPhone | M | yes |
| 015 | C4 | The server keeps a call alive while LiveKit reports the person connected (`POST /v1/livekit/webhook`). The receiver was run against a real LiveKit server on 2026-12-27 and accepted its signed webhooks. Not done: dropping the app's connection mid-call on a phone | `backend/internal/core/mediahook.go`, `backend/internal/talk/jobs.go`, `backend/internal/core/livekit_live_test.go` | On the hosted LiveKit server set the webhook URL and API key; drop the app connection mid-call on a device and check the call survives | S | yes |

### Sign-in and notifications

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 018 | O2 | The code is in place: the app signs in with the Google and Apple SDKs when their client ids are set, the server sends email codes through SMTP when `SMTP_HOST` is set, and `GET /meta` tells the Welcome screen which methods work, so phone sign-in is hidden while SMS is deferred. None of it has run against the real providers: no OAuth client ids and no SMTP account exist yet | `mobile/src/features/onboarding/oauthNative.native.ts`, `backend/internal/account/mail.go`, `backend/internal/account/auth.go` (`signInMethods`) | Create the OAuth clients; set `GOOGLE_CLIENT_IDS`, `APPLE_CLIENT_IDS`, the `EXPO_PUBLIC_GOOGLE_*` build variables and the SMTP variables; sign in on a phone with each method | S | yes |
| 020 | P8 | The app registers the device and its native push token, and the server now has FCM and APNs senders (issue 021), but no keys are set, so nothing is delivered yet; registration is untested on a real phone | `mobile/src/lib/device.ts`, `backend/internal/push` | Set the keys (021), then check a push arrives on both platforms | S | yes |
| 021 | all | FCM (HTTP v1) and APNs senders are built behind `core.App.Push`; a token the provider reports as gone is forgotten. Tested against stand-in servers only: there is no Firebase project or APNs key. Android also needs `google-services.json` in the app build (`GOOGLE_SERVICES_JSON`) | `backend/internal/push/push.go`, `mobile/app.config.js` | Create the Firebase project and the APNs key; set `FCM_CREDENTIALS_FILE`, `APNS_KEY_FILE`, `APNS_KEY_ID`, `APNS_TEAM_ID`; send one push to each platform | S | yes |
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
| 030 | all | `backend/Dockerfile` exists but the image has not been built or run (the Linux build of the binary was checked). It could not be built on the development machine: Docker Desktop does not start there because the Windows "Virtual Machine Platform" feature is off. Nothing is deployed | `backend/` | Build and run the image; deploy API, PostgreSQL and LiveKit in an Indian region. The database and its backups must be encrypted at rest: this is how birth dates and other personal data are encrypted (owner decision, 2026-12-26) | M | review |
| 031 | all | Uploads still go to local disk by default. The S3-compatible store is built (`STORAGE=s3`), and data exports now go to a second, private bucket (`S3_PRIVATE_BUCKET`) that the API reads and serves itself. Neither has run against a real bucket | `backend/internal/account/storage.go`, `backend/internal/account/export.go` | Create the two buckets and the CDN, set the `S3_*` and `MEDIA_BASE_URL` variables, upload, export and delete once for real | S | yes |
| 034 | all | Crash reporting is our own: a released app sends an error nobody caught to `POST /crashes`, the server keeps one row per kind of crash with a count and no user id, and the console lists them (App crashes). Server tested; the app part has not run in a released build. It catches JavaScript errors only: a crash inside native code (the app closing with no JavaScript error) is not caught. Analytics is done: the server records the PRD events for people who gave the analytics consent. `welcome_view` is not recorded (nobody is signed in), and the consent is off by default, so volumes will be low until people opt in | `mobile/src/lib/crash.ts`, `backend/internal/safety/crashes.go`, `console/src/views/Crashes.tsx` | Force an error in a release build and see it in the console; add a native crash reporter (needs a provider) if native crashes matter; decide how the consent is offered | M | yes |

## P2: fix before public launch

Fourteen were fixed on 2026-12-26: feed counts that ignored the tab and filters (035, 036), the free-topic count
(041), the resend cooldown shown as a lock (042), photo rejection reasons (043), the missing busy message (045), the
call report window (052), voice note length (053), sticky moderation notices (056), Activity text in Hindi and
"and N others" (057, 058), notices without a target (059), consent text in Hindi (061) and the quiet-hours check for
calls (062). None of the app-side changes has been checked on a device.

Six more followed the same day: topics held for review with a release path (037), chat search on the server (054),
overdue counts and an hourly alert for appeals, reports and grievances (065), separate moderator and admin
permissions (066), the breach and incident plan in `docs/INCIDENT_PLAN.md` (072) and one slow-loading hook (075).

On 2026-12-27 limits and price lists became changeable without a restart (074): an admin's change from the console
is in force at once, and coin packs, Plus plans, promotion prices and spending limits are stored the same way.

Seven more followed: interest, group, state and category names in Hindi (044), game cards in Hindi (049), swipe
actions on call history and the chat list (051, 055), the removed-chats list with "Put back" (060), reporting a
profile photo or a gift note (064) and search, first-message, language and wish-list limits in config (073). The
Hindi wording is mine and needs a Hindi speaker's review; none of the app changes has been checked on a device.

### Home and onboarding

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 039 | H7 | The PRD asks for a "widen filters" option in the "nobody left" state, but the Carousel has no filters (the H2 filters apply to the feed only) | `mobile/src/app/(tabs)/carousel.tsx:309`, `docs/screens/H7.md` | Owner decision: give the Carousel filters, or drop the option from the PRD | S | yes |
| 040 | H1, H4, P1, P2 | Share now sends `https://shypy.in/t/<id>` and `/u/<id>`. The API serves the two well-known files that let a phone open the link in the app, and a page that offers the app otherwise (it never shows the topic or profile); the app turns the link into its route. Not working yet: the domain does not point at the API, and the signing fingerprints and Apple team id are not set | `backend/internal/account/links.go`, `mobile/src/lib/share.ts`, `mobile/src/app/+native-intent.tsx` | Send `/t/`, `/u/` and `/.well-known/` on shypy.in to the API; set `APPLE_APP_ID` and `ANDROID_CERT_SHA256`; open a shared link on both platforms | S | yes |

### Calls

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 048 | C4 | Switching between Wi-Fi and mobile data is untested and left to LiveKit's reconnect | `mobile/src/voice/livekit.ts` | Test on device; tune reconnect windows | S | review |

### Profile, settings and safety

| # | Screen | Issue | Where | Fix | Size | Checked |
| --- | --- | --- | --- | --- | --- | --- |
| 067 | safety | Ban-evasion check matches on push token and model, which the app never sends (works after 020) | `backend/internal/safety/restrictions.go:151` | Verify after 020 | S | review |
| 071 | India | The helpline numbers are unverified. There is now one list, used by both the report flow and the help screens | `backend/internal/core/moderation.go` | Verify each number before every release | S | yes |
| 106 | all | Found by the contract audit (2026-12-28). Some numbers are literals in handlers, not limits an admin can change: support ticket subject (120) and text (2000), deletion reason (500), upload sizes (10 MB image, 12 MB voice), Carousel cards per call (10) | `backend/internal/account/account.go:29`, `backend/internal/account/uploads.go:25`, `backend/internal/talk/carousel.go` | Move them into `config.Limits` | S | yes |
| 107 | console | Three staff actions answer 409 (as if already handled) for an id that does not exist, instead of 404: ticket reply, photo decision, closing a legal notice | `backend/internal/safety/tickets.go:104`, `backend/internal/safety/photos.go:84`, `backend/internal/safety/legal.go:168` | Tell not-found from closed | S | review |
| 108 | P7, P9, S1 | The app's API types have drifted from the contract: `Bootstrap` has `minVersion` (not sent) and lacks `rulesVersion`, `badges`, `deletion`; `PrivacySettings` lacks `showState` and `acceptGifts`, and no screen offers the `acceptGifts` switch; `Consent` lacks `required`; adding a sign-in method supports only the code form; the restore and spending-limit results are typed too narrowly | `mobile/src/api/types.ts:51`, `mobile/src/api/settings.ts`, `mobile/src/api/money.ts` | Bring the types in line; add the gifts switch to P7 | M | review |
| 109 | H7 | Carousel cards are thinner than the profile the contract promises: received gifts and shared clubs are always empty, and `relation.blockedByMe` and `privateProfile` are never set | `backend/internal/talk/carousel.go:25` | Fill them, or say in the contract that a card is a short profile | S | review |
| 110 | safety | Rejecting a topic that a watch word held (`remove_content`) also gives its author a 7-day warning. The PRD does not say whether a held topic that never went live should count against the person | `backend/internal/safety/admin.go:334` | Owner decision | S | review |
| 111 | all | Some times may be sent with the server's zone offset rather than in UTC (tickets, legal notices, photo review, received gifts): the handlers do not convert them. Not confirmed by running it; any RFC 3339 reader still parses them | `backend/internal/safety/tickets.go:59`, `backend/internal/safety/legal.go:49` | Check the output on a server not set to UTC; convert | S | review |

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

`docs/api.md` was checked against the handlers on 2026-12-28 (every route, then request and response shapes by
reading; faults fixed that day, the rest are issues 106 to 111). Still not checked, so they may hold more issues: Hindi and English string
files key by key (key counts match); layouts at 200% text and with a screen reader; anything that only shows up
on a real device.

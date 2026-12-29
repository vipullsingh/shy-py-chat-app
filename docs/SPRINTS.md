# ShyPy sprint plan for the remaining work

Planned 2026-12-26 from the audit in [STATUS.md](STATUS.md). Each task is described in [ISSUES.md](ISSUES.md).
Tick a task when it is done and verified.

**Deferred by the owner (2026-12-26):** video calls and SMS verification. Sign-in for the beta is Google and
Apple (and email codes if kept); phone sign-in stays hidden and `FEATURE_VIDEO` stays off.

**Assumptions (change these first if they are wrong):** two-week sprints; one backend and one mobile developer;
the owner handles accounts, legal and decisions. Releases follow the PRD: 1 Talk, 2 Belong, 3 Earn, 4 See.
Sprints 1 to 5 get Release 1 to a closed beta in about ten weeks; 6 to 8 are one release each.

| Sprint | Goal | Depends on |
| --- | --- | --- |
| 0 | Accounts and decisions (owner, runs alongside 1 and 2) | nothing |
| 1 | Fix rule-breaking defects and known bugs in existing code | nothing |
| 2 | Real calls on real phones | LiveKit host, developer accounts |
| 3 | Real sign-in (Google, Apple), push and ringing | OAuth, FCM/APNs accounts |
| 4 | Moderation and India compliance | moderation provider, Grievance Officer |
| 5 | Production infrastructure and Release 1 closed beta | hosting account |
| 6 | Release 2: Clubs | Release 1 live |
| 7 | Release 3: Plus, coins, gifts | store billing accounts |
| 8 | Release 4: Video (deferred) | owner reopens it |

## Sprint 0: accounts and decisions (owner)

Long lead times; several block later sprints. Start now.

- [ ] Apple Developer and Google Play accounts; bundle ID `in.shypy.app` registered on both
- [ ] Google and Apple OAuth client IDs
- [ ] FCM and APNs keys; CallKit / VoIP push entitlement
- [ ] LiveKit: cloud or self-hosted in an Indian region (blocks sprint 2)
- [ ] Image moderation and CSAM-matching provider (blocks sprint 4)
- [ ] Hosting, PostgreSQL, object storage and CDN in an Indian region
- [ ] Domain `shypy.in`: Terms, Privacy Policy, guidelines pages, app links
- [ ] PRD open decisions: launch languages, rupee prices, age-verification provider, Grievance Officer,
      moderation team in-house or outsourced, trademark search, success targets
- [ ] Lawyer review of the India requirements; helpline numbers re-checked

## Sprint 1: correctness and safety in existing code

No outside dependency. Every task needs a test.

Privacy and safety
- [x] P2: enforce private profiles on the server (profile, user topics, user clubs endpoints)
- [x] M2/K2: do not deliver photos that are "in review"
- [x] K4: a moderator mute cannot be undone by the muted speaker
- [x] R1: reason key `spam` to `scam` in the app fallback and both string files
- [x] R1: chat-list report sends a valid target; add Block to the chat request card (M1)
- [x] R1: add report entry points for photo and gift note
- [x] O4: after an under-18 result, sign-in shows "ShyPy is for adults", not "Couldn't send the code"
- [x] M3: all moderation notices stay until opened
- [x] P9: account deletion requires a fresh sign-in on the server

Coins
- [x] Idempotency key required on gift and promote
- [x] H5: automatic refund when a promotion is not delivered
- [ ] S1: Restore purchases sends real receipts (finished in sprint 7)

Behaviour bugs
- [x] H3: Wake me up, app sends `source: "wake"` so the author is rung
- [x] H3: a topic can be held for review (backend never sets `held`)
- [x] H7: app sends `presence.focus` so users waiting on the Carousel stay available
- [ ] H7: empty state offers "widen filters" (issue 039: needs an owner decision, the Carousel has no filters)
- [x] H1: new-topics count respects the active tab and filters; H2: count uses the current tab
- [x] O3: resend cooldown shows its own message, not "Too many wrong codes"
- [x] C2: requester is told "busy" when another request is accepted
- [x] C4: in-call chat carries over when both become contacts
- [x] M2, K2: server enforces voice note length even when the app omits the duration
- [x] M3: grouped likes show the count; every notice has a target
- [x] P6: archived and cleared chats list
- [x] C8, M1: swipe actions

Rules
- [x] Move literals into `backend/internal/config` (clubs, search, gifts, wish list, report window) and read them
      in the app; fix the 80 / 60 room title mismatch
- [x] Server-written text in Hindi: activity, notifications, game cards, interests, states, consents, presets; the app
      has its own Hindi text for server error codes
- [x] Production refuses to start with dev defaults for `JWT_SECRET`, LiveKit keys or CORS
- [x] One shared slow-loading hook in `mobile/src/ui`, used on every screen
- [x] CI workflow: `go vet`, `go test`, `tsc`, lint, `npm run e2e`

## Sprint 2: real calls on real phones

- [ ] `eas.json` (done). A local Android debug build compiled every module but stopped at the C++ step on
      Windows' path-length limit; Android and iOS development builds installed on test phones are open (issue 011)
- [ ] LiveKit server running; first real two-phone voice call (C3, C4)
- [x] Backend closes the LiveKit room when a call ends: hang-up, block, moderation (C4)
- [x] Backend revokes publish on mute or demotion and ejects on removal in live rooms (K4); written, not yet run
      against a LiveKit server (issue 012)
- [x] LiveKit webhooks as the source of call liveness, alongside the app WebSocket; written, LiveKit must be set to
      send them (issue 015)
- [ ] Android foreground service: written (issue 013); audio with the screen locked is untested on both platforms
- [ ] C4: on hold during a phone call: Android written, iOS open (issue 014); Wi-Fi to mobile data handover without
      a drop is untested (issue 048)
- [x] K4: minimised live room bar, like the mini call bar; not yet tried on a device
- [ ] Device pass over all 47 screens: gestures, permission prompts, keyboard, back button
- [ ] Hindi and 200% text pass; screen-reader pass; fix hard-coded English labels
- [ ] Record results per screen in STATUS.md

## Sprint 3: real sign-in (Google, Apple), push and ringing

- [x] O3: production must fail, not log, when no code sender is configured; email sender if email codes are kept
- [x] O2: hide phone sign-in while SMS is deferred (the server says which methods work; `GET /meta` `signIn`)
- [ ] O2: Google and Apple sign-in SDKs: wired, a cancelled sign-in returns without an error; the OAuth client ids
      and a run on a phone are open (issue 018). Email codes are sent by SMTP once an account is set
- [x] App registers the device and push token (`POST /devices`)
- [ ] FCM and APNs sender behind `core.App.Push`: built and tested against stand-ins; the keys and a real push are
      open (issue 021)
- [ ] C3: CallKit and Android telecom incoming-call screen for calls between Faves
- [x] C2: first request pushed, the rest grouped
- [ ] P8: Wake me up rings during quiet hours; other pushes do not
- [x] P9: active devices show model and platform; add and remove sign-in methods (phone and email by code)
- [ ] Ban evasion check works once push tokens arrive
- [ ] Universal and app links for shared topics and profiles (H1, H4, P1, P2): built; the domain, the signing
      fingerprints and a device test are open (issue 040)
- [ ] O1, O2, O5: real store, Terms, Privacy and guidelines URLs

## Sprint 4: moderation and India compliance

The PRD puts the moderator console in Release 1.

- [x] Moderator web console: queue, case view with blurred evidence, actions, appeals, word list, audit log
- [ ] Host the console behind staff-only access (issue 024)
- [x] Court-order (legal notice) queue in the API and the console
- [x] Separate moderator and admin permissions
- [ ] Image moderation provider behind `CheckImage` (issue 025)
- [x] Photo review queue with approve and reject plus reason (O6, P3)
- [x] Text safety beyond the 7-word list; Hindi coverage (whole-word lists in English, Hindi and Hindi in Latin
      letters; a native speaker should review them)
- [x] Grievance tickets: staff queue (API), 7-day timer, reply to the user
- [x] Ticket view in the console
- [ ] Grievance Officer: real details
- [x] Court-order queue with the 3-hour deadline; overdue alerts for all deadlines
- [ ] O4: platform age signal; extra verification when signals disagree or a user is reported as underage
- [x] P9: data export produces a downloadable archive
- [x] One-year retention rule (registration details kept apart for `retentionDays`, then purged; a lawyer should
      confirm what must be kept)
- [ ] Verify the helpline list (issue 071)
- [x] Behaviour signals: short calls, decline rate, copy-paste; coordinated reports and ratings (C7)
- [ ] R3: appeal decision deadline enforced; K6: ban reason shown to the member with an appeal route
- [x] Breach and incident plan (document): `docs/INCIDENT_PLAN.md`; names and lawyer review still open

## Sprint 5: production and Release 1 closed beta

- [ ] Dockerfile; deploy API, PostgreSQL and LiveKit in an Indian region, with the database and its backups
      encrypted at rest (this covers birth dates; owner decision 2026-12-26)
- [ ] Object storage and CDN behind an upload interface: the interface and an S3-compatible store are built
      (`STORAGE=s3`), with a private bucket for data exports; real buckets and a CDN are not set up (issue 031)
- [x] Health check includes the database; general per-IP and per-user rate limiter
- [x] Remote config that changes limits and prices without a deploy: an admin stores limits and price lists from
      the console; they are in force at once, with no restart
- [x] Analytics pipeline honouring the analytics consent; emit the PRD event list, no message or topic text
- [x] Crash reporting for JavaScript errors (own endpoint + console page); native crashes not caught
- [ ] Measure the PRD performance targets; load test accept and call setup
- [ ] Emulator and modified-app checks
- [x] e2e extended to search, carousel, reports, appeals, settings, deletion
- [ ] First mobile component tests
- [x] Feature flags off for clubs, money, video and games, including on the server and the Clubs tab
- [ ] Store listings, screenshots, review notes and demo account
- [ ] Closed beta with real users; fix what it finds

## Sprint 6: Release 2, Clubs

- [x] `FEATURE_CLUBS` enforced on the server
- [x] K1: ranking uses the recent moderation record; "Full" shown before a join attempt
- [x] K2: gift button in the club composer, gift tied to the club
- [x] K5: inactive leader, leadership is offered and accepted, not transferred automatically
- [x] Club oversight in the moderator console
- [x] e2e for clubs, club chat and rooms
- [ ] Device test of a room with several speakers (issue 088)

## Sprint 7: Release 3, Plus, coins and gifts

- [ ] Store billing SDK in the app; App Store and Google Play verifiers behind `StoreVerifier`
- [ ] S1: prices from the store in local currency; working Restore purchases
- [ ] S1, S2: pending and cancelled purchase states
- [ ] S2: store refund notifications reverse the ledger entry (append-only): the webhook and the reversal are built;
      reading real store notices waits for the store verifiers (issue 094)
- [x] S3: scam threshold and grace days from config
- [x] e2e for Plus, purchase and promote (refund is covered by the Go tests)
- [ ] Sandbox purchases on both stores

## Sprint 8: Release 4, Video (deferred)

Parked with SMS verification (DLT registration, SMS sender, country code picker). Do not start until the owner
reopens them.

- [ ] C5: camera preview with filters and masks
- [ ] C5: block screenshots and hide video in the app switcher
- [ ] C5: drop to voice on a weak network
- [ ] Device test of video on low-end Android
- [ ] Then: Tamil, Telugu, Bengali and Marathi strings

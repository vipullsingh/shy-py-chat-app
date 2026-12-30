# ShyPy

A voice-first social app where adults meet by topic. Post what you want to talk about, others ask to talk, and a
call starts only when both people agree. Launch market: India (English and Hindi), Android and iOS.

- Product requirements: [`ref/ShyPy PRD.md`](ref/ShyPy%20PRD.md)
- Screens (47, light and dark, SVG): [`design/screens`](design/screens) — open [`design/index.html`](design/index.html) for the gallery
- API contract: [`docs/api.md`](docs/api.md)
- Per-screen specs: [`docs/screens`](docs/screens/README.md)

## Run it

Requirements: Go 1.24+, Node 20+. No database install needed in dev (an embedded PostgreSQL is downloaded on first run).

```bash
npm run api      # http://localhost:8080  (sign in with any +91 number, code 123456)
npm run app      # Expo dev server; press w for web, a for Android
```

Calls and live rooms need a LiveKit server. Every call carries real audio or fails to connect; nothing is simulated:

```bash
npm run livekit                      # media server on :7880 with the API's dev key (first run downloads it into .tools/)
cd mobile && npx expo run:android    # builds and installs the development build (voice and video)
```

Expo Go has no WebRTC, so there the app carries voice through LiveKit's browser client in a hidden WebView:
real audio, no video, development only. Without a media server the call screen says it could not connect.

## Status

What has been verified, and how:

- **Backend:** `go test ./...` passes for all six packages (rules such as atomic acceptance under 16 concurrent accepts,
  the append-only coin ledger, limits, blocks, moderation). `npm run e2e` drives a live server through
  sign-up, topic, request, acceptance, call, chat, gift, promotion, Plus, search, the Carousel, settings, a report,
  account deletion and block: 91 checks, 110 with a club and a live room when the API is started with
  `LIMITS_JSON={"clubMinAccountDays":0}`, and 139 with `E2E_STAFF=1`, which makes two moderators and runs a
  moderation case and its appeal.
- **App:** typechecks, lints and exports for web and Android. The web build was loaded signed in against the live
  server and about 20 screens were checked by screenshot. **Not yet run on a phone or emulator**, so gestures, system
  permission prompts, real audio and push are untested.
- **Voice:** media tokens are issued and the LiveKit client is wired, but no call has been placed through a LiveKit server.

Known gaps in the app: system call screen (CallKit / Android telecom), screenshot blocking in video, video filters
and real store purchases. Google and Apple sign-in use the providers' SDKs once their client ids are set (below);
until then only a development build can sign in that way.

## Before a real launch

These are deliberately behind interfaces with development stand-ins; each needs an account and credentials:

| Piece | Where | Needed |
| --- | --- | --- |
| SMS codes | `backend/internal/account` (sender interface) | DLT-registered SMS provider for India (deferred; phone sign-in stays hidden until then) |
| Email codes | `backend/internal/account/mail.go` (SMTP, built) | An SMTP account: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` |
| Google / Apple sign-in | server: ID-token verifier; app: `mobile/src/features/onboarding/oauthNative.native.ts` (both built) | OAuth client IDs: `GOOGLE_CLIENT_IDS`, `APPLE_CLIENT_IDS` on the server; `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` and `GOOGLE_IOS_URL_SCHEME` for the app build |
| Push | `backend/internal/push` (FCM and APNs senders, built) | A Firebase service-account file (`FCM_CREDENTIALS_FILE`) and `GOOGLE_SERVICES_JSON` for the Android build; an APNs key (`APNS_KEY_FILE`, `APNS_KEY_ID`, `APNS_TEAM_ID`) |
| Ringing when the app is closed | not built | CallKit / Android telecom screen, VoIP push entitlement |
| Shared links | `backend/internal/account/links.go`, `mobile/src/app/+native-intent.tsx` (built) | `shypy.in` sending `/t/`, `/u/` and `/.well-known/` to the API; `APPLE_APP_ID` and `ANDROID_CERT_SHA256` |
| Store purchases | `backend/internal/money` (`StoreVerifier`) | App Store Server API + Google Play Developer API credentials, product IDs |
| Photo moderation and CSAM matching | `core.App.CheckImage` | A moderation provider; photos are held "in review" in prod until then |
| Media storage | `backend/internal/account` uploads and exports (S3 client built) | A public bucket + CDN and a private bucket in an Indian region |
| Hosting | — | PostgreSQL, the API, and LiveKit in an Indian cloud region. The database and its backups must be encrypted at rest (this is how birth dates are encrypted) |
| Moderator console (web) | `console/` (queue, cases, appeals, tickets, word list, audit log) | Hosting behind staff-only access, its origin in `CORS_ORIGINS` |
| Legal | PRD §10, §12 | Grievance Officer, trademark search, lawyer review of the India table, helpline numbers re-checked |

## Moderator console

`npm run console` starts the staff web app on http://localhost:5174 (first run: `cd console && npm install`). It talks
to the API at `VITE_API_URL` (default `http://localhost:8080`) and uses the colours in `design/tokens.json`.

Staff sign in with the same one-time code as the app; access comes from the account's role, which the server checks
on every call. A moderator works the queues; only an admin can change the word list, read the audit log or refund a
purchase. There is no screen for granting roles, on purpose. Give an account the role from the server, with
`DATABASE_URL` set (without it the command uses the dev database):

```bash
cd backend && go run ./cmd/staff <user id> moderator   # or admin, or user to take it away; takes effect at their next sign-in
```

Outside dev, build it with `npm run build` in `console/`, host `console/dist` where only staff can reach it, and add
its origin to `CORS_ORIGINS`.

## Running outside dev

`ENV=prod` (anything but `dev`) refuses to start unless these are set: `DATABASE_URL`, `JWT_SECRET` and
`LIVEKIT_API_SECRET` (32+ characters each), `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `CORS_ORIGINS` (a list, not `*`).
Also set `PUBLIC_URL`, and `TRUST_PROXY=true` behind a load balancer so request limits see the real client address.

Later releases are off outside dev until switched on: `FEATURE_CLUBS`, `FEATURE_MONEY`, `FEATURE_VIDEO`,
`FEATURE_GAMES`. `GET /v1/meta` tells the app which sign-in methods work, and the Welcome screen shows only those:
email codes need `SMTP_HOST` and `EMAIL_FROM` (plus `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`), Google and Apple need
`GOOGLE_CLIENT_IDS` and `APPLE_CLIENT_IDS`, and phone codes need an SMS provider, which is not built.

Optional settings:

- `LIMITS_JSON`: change any limit without a build, e.g. `{"clubMinAccountDays":0}`. An admin can also store limits
  and price lists (coin packs, Plus plans, promotion, spending limits) from the console (Limits page). A stored
  value is in force at once, and within a minute on every other node; no restart is needed.
- `STORAGE=s3` with `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `MEDIA_BASE_URL`
  (the CDN in front of the bucket) and `S3_PRIVATE_BUCKET`: uploads go to the public bucket instead of local disk,
  and "download my data" archives go to the private one, which must not be public or behind the CDN.
- Push: `FCM_CREDENTIALS_FILE` (the Firebase service-account JSON) for Android; `APNS_KEY_FILE` (the .p8 key),
  `APNS_KEY_ID`, `APNS_TEAM_ID`, and `APNS_SANDBOX=true` for development builds, for iOS. `APNS_TOPIC` defaults to
  `in.shypy.app`. With neither, pushes are only logged.
- Shared links: `SHARE_BASE_URL` (default `https://shypy.in`), `APPLE_APP_ID` (`<TeamID>.in.shypy.app`) and
  `ANDROID_CERT_SHA256` (comma-separated signing fingerprints). The share host must send `/t/`, `/u/` and
  `/.well-known/` to the API.
- LiveKit webhook: point the LiveKit server's webhook at `PUBLIC_URL/v1/livekit/webhook` with the same API key, so
  a call survives a dropped app connection while the audio is still up.
- Store refund notices: `PUBLIC_URL/v1/store/notifications/ios` and `/android`, once a store verifier is installed.

`backend/Dockerfile` builds the API image (`docker build -t shypy-api backend`).

## Building the app for a phone

`mobile/eas.json` has three profiles. From `mobile/`: `npx eas-cli@latest build --profile development --platform android`
makes a development build (an APK you install on a test phone, with real calls); `preview` makes an installable
release build and `production` a store build. iOS builds need the Apple Developer account. For a local Android
build with the Android SDK installed: `npx expo run:android`. On Windows this needs long paths turned on
(`LongPathsEnabled`), or the C++ step fails on a path over 260 characters.

Set at build time when the accounts exist: `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`,
`EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, `GOOGLE_IOS_URL_SCHEME` and `GOOGLE_SERVICES_JSON` (see `mobile/app.config.js`).

## Repository layout

```
ref/        PRD
docs/       API contract, per-screen specs
design/     tokens, SVG generator, generated screens
backend/    Go API
mobile/     Expo app
tools/      generators
.claude/    Claude Code setup (skills, agents, permissions)
```

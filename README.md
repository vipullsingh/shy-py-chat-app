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

Real voice and video need a LiveKit server and a development build (not Expo Go):

```bash
docker run --rm -p 7880:7880 -p 7881:7881 -p 7882:7882/udp livekit/livekit-server --dev   # key devkey / secret "secret"
cd mobile && npx expo run:android
```

Without them the app uses a simulated voice session so every flow still works end to end.

## Status

What has been verified, and how:

- **Backend:** `go test ./...` passes for all six packages (rules such as atomic acceptance under 16 concurrent accepts,
  the append-only coin ledger, limits, blocks, moderation). `npm run e2e` drives a live server with two users through
  sign-up, topic, request, acceptance, call, chat, gift, promotion, Plus and block: 56 checks, or 75 with a club
  and a live room when the API is started with `LIMITS_JSON={"clubMinAccountDays":0}`.
- **App:** typechecks, lints and exports for web and Android. The web build was loaded signed in against the live
  server and about 20 screens were checked by screenshot. **Not yet run on a phone or emulator**, so gestures, system
  permission prompts, real audio and push are untested.
- **Voice:** media tokens are issued and the LiveKit client is wired, but no call has been placed through a LiveKit server.

Known gaps in the app: system call screen (CallKit / Android telecom), screenshot blocking in video, video filters,
real Google/Apple sign-in SDKs, real store purchases and a minimised live room.

## Before a real launch

These are deliberately behind interfaces with development stand-ins; each needs an account and credentials:

| Piece | Where | Needed |
| --- | --- | --- |
| SMS codes | `backend/internal/account` (sender interface) | DLT-registered SMS provider for India |
| Google / Apple sign-in | `backend/internal/account` (ID-token verifier) | OAuth client IDs |
| Push and ringing | `core.App.Push` | FCM + APNs keys, CallKit / Android telecom entitlement |
| Store purchases | `backend/internal/money` (`StoreVerifier`) | App Store Server API + Google Play Developer API credentials, product IDs |
| Photo moderation and CSAM matching | `core.App.CheckImage` | A moderation provider; photos are held "in review" in prod until then |
| Media storage | `backend/internal/account` uploads | Object storage + CDN in an Indian region |
| Hosting | — | PostgreSQL, the API, and LiveKit in an Indian cloud region. The database and its backups must be encrypted at rest (this is how birth dates are encrypted) |
| Moderator console (web) | `console/` (queue, cases, appeals, tickets, word list, audit log) | Hosting behind staff-only access, its origin in `CORS_ORIGINS`; club oversight and a legal-notice queue are not built |
| Legal | PRD §10, §12 | Grievance Officer, trademark search, lawyer review of the India table, helpline numbers re-checked |

## Moderator console

`npm run console` starts the staff web app on http://localhost:5174 (first run: `cd console && npm install`). It talks
to the API at `VITE_API_URL` (default `http://localhost:8080`) and uses the colours in `design/tokens.json`.

Staff sign in with the same one-time code as the app; access comes from the account's role, which the server checks
on every call. A moderator works the queues; only an admin can change the word list, read the audit log or refund a
purchase. There is no screen for granting roles, on purpose. Give an account the role in the database:

```sql
update users set role = 'moderator' where id = '<user id>';   -- or 'admin'; takes effect at their next sign-in
```

Outside dev, build it with `npm run build` in `console/`, host `console/dist` where only staff can reach it, and add
its origin to `CORS_ORIGINS`.

## Running outside dev

`ENV=prod` (anything but `dev`) refuses to start unless these are set: `DATABASE_URL`, `JWT_SECRET` and
`LIVEKIT_API_SECRET` (32+ characters each), `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `CORS_ORIGINS` (a list, not `*`).
Also set `PUBLIC_URL`, and `TRUST_PROXY=true` behind a load balancer so request limits see the real client address.

Later releases are off outside dev until switched on: `FEATURE_CLUBS`, `FEATURE_MONEY`, `FEATURE_VIDEO`,
`FEATURE_GAMES`. Sign-in codes fail with `send_failed` until an SMS or email sender is wired in.

Optional settings:

- `LIMITS_JSON`: change any limit without a build, e.g. `{"clubMinAccountDays":0}`. An admin can also store limits
  from the console (Limits page); stored values apply at the next restart.
- `STORAGE=s3` with `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` and `MEDIA_BASE_URL`
  (the CDN in front of the bucket): uploads go to object storage instead of local disk.
- LiveKit webhook: point the LiveKit server's webhook at `PUBLIC_URL/v1/livekit/webhook` with the same API key, so
  a call survives a dropped app connection while the audio is still up.
- Store refund notices: `PUBLIC_URL/v1/store/notifications/ios` and `/android`, once a store verifier is installed.

`backend/Dockerfile` builds the API image (`docker build -t shypy-api backend`).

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

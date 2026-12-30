# ShyPy

Voice-first social app for adults (18+) in India: post a topic, others ask to talk, a call starts only when both
agree. Product source of truth: `ref/ShyPy PRD.md`.

## Map

| Path | What |
| --- | --- |
| `ref/ShyPy PRD.md` | The PRD. Screen IDs (O1, H1, C4 …) are used everywhere: files, tickets, analytics |
| `docs/screens/<ID>.md` | One small spec per screen, generated from the PRD (`node tools/split-prd.mjs`). Read this, not the whole PRD |
| `docs/api.md` | The API contract between backend and mobile. Change it first, then both sides |
| `design/` | Design system: `tokens.json` (colours, type, radii), SVG generator (`src/`), output `screens/{light,dark}/*.svg`, gallery `index.html` |
| `backend/` | Go API (HTTP + WebSocket, PostgreSQL). See `backend/CLAUDE.md` |
| `mobile/` | Expo React Native app (expo-router, TypeScript). See `mobile/CLAUDE.md` |
| `console/` | Moderator web console (Vite + React, staff only) over `/v1/admin/*`. English only; colours from `design/tokens.json` |
| `tools/` | `split-prd.mjs`, `sync-tokens.mjs`, `routes.json` (screen ID → route + endpoints) |
| `.claude/skills/` | `/build-screen <ID>`, `/add-endpoint`, `/verify`, and `shypy-design` (visual direction) |

## Commands

```bash
npm run api            # backend in dev mode (embedded PostgreSQL, OTP code 123456) on :8080
npm run app            # Expo dev server (press a / i / w)
npm run console        # moderator web console on :5174
npm run test           # go test ./... + mobile typecheck
npm run e2e            # smoke test against the running API (91 checks; 110 with clubs: start the API with LIMITS_JSON={"clubMinAccountDays":0}; 139 with E2E_STAFF=1, which also runs a moderation case and its appeal)
npm run design         # regenerate all SVG screens + gallery
npm run tokens         # copy design/tokens.json into mobile/src/theme/tokens.ts
npm run voice-bridge   # repack livekit-client for the Expo Go WebView call path (after upgrading livekit-client)
npm run specs          # regenerate docs/screens from the PRD
```

## How to work here

1. Find the screen ID. Read `docs/screens/<ID>.md` and look at `design/screens/dark/<ID>-*.svg`.
2. Backend first when the endpoint is missing: contract in `docs/api.md` → handler + test in `backend/internal/<domain>`.
3. Then the screen in `mobile/` using `src/ui` components, theme tokens and i18n strings (English + Hindi).
4. Verify for real before saying done: `go test`, `tsc`, and run the flow (`/verify`).

## Rules that are easy to break

- **Mutual consent.** No call or private chat starts without a request and an acceptance. No random pairing.
- **18+ only.** Never weaken the age check; never design for or market to minors.
- **Privacy.** Phone numbers and emails never reach other users. State is shown only if shared. Decline reasons are never shown. Reporters stay anonymous.
- **Server decides.** Limits, blocks, roles and prices are enforced in `backend/`; the app only reflects them. Numbers come from config (`backend/internal/config`), never literals.
- **Report and Block** are two separate, labelled actions wherever another user's content appears.
- **Coins.** Append-only ledger, idempotency key on every purchase and spend, no cash-out, no transfers.
- **Logs and analytics** never contain message text, topic text, notes or audio.
- **Look.** Follow `.claude/skills/shypy-design/SKILL.md`. Colours only from tokens; no purple; one primary button per screen.
- **Originality.** Our own name, layouts, icons, illustrations and wording. Do not copy another app.
- **Strings** live in `mobile/src/i18n/{en,hi}/<namespace>.json`; layouts must fit Hindi and 200% text.

## Decisions already made (do not reopen without the owner)

- Mobile: Expo. Calls are always real or fail to connect: there is no simulated session. A dev build and the web
  use LiveKit directly; Expo Go carries voice through LiveKit's browser client in a hidden WebView (dev only, no
  video). Backend: Go standard
  library router, pgx, PostgreSQL. Realtime: one WebSocket per session, in-process hub. Voice/video: LiveKit.
- Redis is not used yet: presence, timers and locks are in-process + PostgreSQL row locks (single node). Add Redis
  or NATS behind `realtime.Hub` when a second node is needed.
- Store payments, SMS, push, OAuth and image moderation sit behind interfaces with dev implementations; real
  providers are a configuration task listed in `README.md`.
- All four PRD releases are built; `FEATURE_*` env flags hide later ones.

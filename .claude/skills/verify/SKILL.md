---
name: verify
description: Verify a ShyPy change actually works before reporting it done: backend tests, mobile typecheck, and an end-to-end run of the affected flow against the dev API. Use after any code change and whenever asked to check, test or confirm something works.
---

# Verify

Run what applies to the change and report exactly what ran and what it printed. If a step could not run, say so.

1. **Backend** (any change under `backend/`):
   `cd backend && gofmt -l . && go vet ./... && go test ./...`
2. **Mobile** (any change under `mobile/`):
   `cd mobile && npx tsc --noEmit` then `npx expo export --platform web` (catches bundling errors).
3. **Design** (tokens or `design/src`): `node design/build.mjs`, screenshot the gallery in both themes and look at it.
4. **The flow itself.** Start the API (`npm run api`, wait for "ShyPy API listening") and drive the endpoints with
   curl: sign in with `POST /v1/auth/otp/start` (+91 number) and `/verify` (code 123456), finish onboarding, then
   exercise the changed endpoints with two users when the feature involves two people. Stop the server you started.
5. **UI.** For a screen change, run `npx expo start --web`, open the route, and check loading, empty, error, and
   the dark theme.

A passing typecheck is not proof a screen works. Say which of the five levels you reached.

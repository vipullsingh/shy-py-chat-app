---
name: build-screen
description: Build or finish one ShyPy app screen end to end from its screen ID (e.g. /build-screen H4): spec, design, missing API, UI, strings, states and verification. Use whenever asked to implement, complete or fix a screen or one of the global sheets (C1, C2, S3, R1, R2).
---

# Build a screen

Argument: a screen ID from the PRD (O1–O8, H1–H7, C1–C8, K1–K6, M1–M3, P1–P9, S1–S3, R1–R3).

1. **Read** `docs/screens/<ID>.md` (spec, route file, endpoints) and open the mockups
   `design/screens/dark/<ID>-*.svg` and `design/screens/light/<ID>-*.svg`. Read `mobile/CLAUDE.md` once.
2. **API.** Check every endpoint the screen needs in `docs/api.md` and that the handler exists in `backend/internal/*`.
   If something is missing, use the `add-endpoint` skill first.
3. **Data.** Add or reuse typed calls in `mobile/src/api/<area>.ts` and react-query hooks next to the screen.
   Server state lives in react-query; cross-screen client state in the zustand stores; realtime updates come from
   `src/realtime/socket` events and update the query cache.
4. **UI.** Build in the route file listed in the spec using `src/ui` components and `useTheme()`. Match the mockup's
   layout and hierarchy. Follow `.claude/skills/shypy-design/SKILL.md`.
5. **Every state in the spec's "States" line**, plus the global ones: skeleton loading (retry after 10 s), offline,
   empty with one next action, error with retry, and the server's `limit_reached` / `restricted` / `plus_required`
   errors (open the Plus offer with the matching benefit, never during a call or safety flow).
6. **Strings** in `mobile/src/i18n/{en,hi}/<namespace>.json` under the area namespace. No literals in JSX.
7. **Accessibility.** Labels and roles on every pressable, 44 pt targets, works at 200% text, colour never alone.
8. **Report and Block** reachable wherever another user's content shows (`ReportSheet`, `BlockDialog`).
9. **Verify** with the `verify` skill. Report what you ran and what you saw, including anything not verified.

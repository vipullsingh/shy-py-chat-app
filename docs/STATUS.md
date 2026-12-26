# ShyPy completion status

Last audit: 2026-12-26, commit `0054b6b`. Every known issue is listed by priority in [ISSUES.md](ISSUES.md);
the order of work is in [SPRINTS.md](SPRINTS.md). Video calls and SMS verification are deferred by the owner.

## Summary

| Measure | Estimate | Meaning |
| --- | --- | --- |
| Feature code against the PRD | about 90% | Screens, API and rules that exist in code and match the spec |
| Ready to launch Release 1 (Talk) | about 60% | The same, plus real providers, real devices, moderation tooling, hosting and legal |

The code for all four releases exists and is wired to the real API; no screen uses fake data. What is missing is
almost everything that touches the outside world: no call has run through a LiveKit server, the app has never run
on a phone, and SMS, push, store billing, photo moderation and the moderator console have no real implementation.

The two overall figures are judgements, not measurements. The per-screen figures below are counted (see Method).

## By area

| Area | Done | Notes |
| --- | --- | --- |
| PRD, screen specs, API contract | 100% | 47 screen specs generated from the PRD |
| Design system and mockups | 100% | 47 screens, light and dark |
| Backend API and rules | about 90% | Tests pass in 6 packages; gaps are listed in the sprints |
| App screens (47) | 93.5% | Mean of the per-screen scores below; read from code, not run on a device |
| Verified on a real device | 0% | Web build only, about 20 screens by screenshot |
| Real voice and video | about 40% | Tokens and client are wired; never run against LiveKit; server never closes a media room |
| Third-party providers | about 10% | Only the OAuth token verifier (server side) and the LiveKit client are real |
| Moderator console | about 35% | API exists under `/v1/admin`; no web front end, no photo, grievance or court-order queues |
| Analytics | 0% | No pipeline; none of the PRD events are emitted |
| India compliance in code | about 55% | Deletion and consent records done; export, grievance handling, age verification partial |
| Hosting, CI and release tooling | about 15% | Migrations, logging, health and shutdown exist; no Dockerfile, CI or `eas.json` |
| Automated tests | about 50% | Go tests are good; e2e covers the Talk path only; no mobile tests |

## By screen

Score = (implemented + half of partly implemented) / spec items.

| Area | Screens | Mean |
| --- | --- | --- |
| Onboarding | O1 93, O2 85, O3 90, O4 72, O5 93, O6 95, O7 94, O8 93 | 89% |
| Home and Carousel | H1 97, H2 96, H3 94, H4 98, H5 93, H6 95, H7 97 | 96% |
| Calls | C1 100, C2 95, C3 96, C4 93, C5 80, C6 97, C7 93, C8 92 | 93% |
| Clubs | K1 93, K2 97, K3 100, K4 93, K5 97, K6 98 | 96% |
| Chats and activity | M1 94, M2 96, M3 86 | 92% |
| Profile | P1 98, P2 93, P3 94, P4 100, P5 100 | 97% |
| Settings | P6 96, P7 100, P8 91, P9 87 | 94% |
| Plus, coins, gifts | S1 84, S2 83, S3 98 | 88% |
| Safety | R1 90, R2 100, R3 97 | 96% |

Lowest: O4 Age check (72), C5 Video call (80), S2 Coin store (83), S1 Plus (84), O2 Welcome (85), M3 Activity (86).

## Defects that break a project rule

These are in code that otherwise looks finished. They are the first sprint.

| Rule | Defect | Where |
| --- | --- | --- |
| Privacy | A private profile is locked only in the app; the server still returns bio, photos, interests and gifts | `backend/internal/account/profile.go:171` |
| Safety | A photo marked "in review" is still delivered in chat | `backend/internal/community/clubchat.go:210` |
| Safety | Muting, demoting or removing a room speaker changes the database only; their audio keeps flowing, and they can unmute themselves | `backend/internal/community/rooms.go:671`, `:746` |
| Safety | Ending a call (hang-up, block, moderation) does not close the LiveKit room | `backend/internal/talk/calls.go` |
| Safety | Reporting with the fallback reason `spam` fails; the server only accepts `scam` | `mobile/src/features/safety/ReportSheet.tsx:20` |
| Safety | Reporting from the chat list sends a conversation ID as a message ID and gets a 404 | `mobile/src/app/(tabs)/chats.tsx:165` |
| Coins | The idempotency key is optional on gift and promote | `backend/internal/money/register.go:69` |
| Coins | The app promises an automatic refund for a failed promotion; no code issues one | `backend/internal/core/coins.go:20` |
| 18+ | No platform age signal and no extra verification when signals disagree | `backend/internal/account/onboarding.go` |
| 18+ | Birth date is stored unencrypted | `backend/internal/db` `0001_init.sql:11` |
| Server decides | Production starts with the dev `JWT_SECRET`, LiveKit keys and CORS `*` if they are unset | `backend/cmd/api/main.go` |
| Config, not literals | Literals in clubs, search, gifts and several screens; room title limit is 80 on the server and 60 in the app | `backend/internal/community/register.go:21` |
| English + Hindi | Server-written text is English only: activity, notifications, game cards, interests, consents | several |

## Method

- **Run:** `go vet` and `go test ./...` (pass, 6 packages) and `tsc --noEmit` (pass). `npm run e2e` was not run.
- **Read:** each of the 47 screens was compared with `docs/screens/<ID>.md` item by item, and PRD sections 2 and
  10 to 12 were compared with the code. Nothing was run on a device, so a screen scored 100 can still fail there.
- **Not checked:** `docs/api.md` against the handlers; Hindi and English files key by key (key counts match);
  layouts at 200% text.

## Keeping this file current

1. When an issue is fixed and verified, delete its row in [ISSUES.md](ISSUES.md) and tick the task in
   [SPRINTS.md](SPRINTS.md).
2. Re-score the screen: run the `prd-checker` agent on its ID and update the number in "By screen".
3. When a row in "Defects that break a project rule" is fixed, delete it.
4. Update the area estimates and the audit line at the top at the end of each sprint.

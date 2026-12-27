# ShyPy completion status

Last audit: 2026-12-26, commit `0054b6b`. Area notes and the defect table were brought up to date on 2026-12-27
after the P0, P1 and P2 fixes; the per-screen scores were not re-counted. Every known issue is listed by priority in [ISSUES.md](ISSUES.md);
the order of work is in [SPRINTS.md](SPRINTS.md). Video calls and SMS verification are deferred by the owner.

## Summary

| Measure | Estimate | Meaning |
| --- | --- | --- |
| Feature code against the PRD | about 95% | Screens, API and rules that exist in code and match the spec |
| Ready to launch Release 1 (Talk) | about 65% | The same, plus real providers, real devices, moderation tooling, hosting and legal |

The code for all four releases exists and is wired to the real API; no screen uses fake data. What is missing is
almost everything that touches the outside world: no call has run through a LiveKit server, the app has never run
on a phone, and SMS, push, store billing, and photo moderation have no real implementation. Every issue that could
be closed in code alone has been; what is left in [ISSUES.md](ISSUES.md) needs a device, an account with a
provider, or an owner decision.

The two overall figures are judgements, not measurements. The per-screen figures below are counted (see Method).

## By area

| Area | Done | Notes |
| --- | --- | --- |
| PRD, screen specs, API contract | 100% | 47 screen specs generated from the PRD |
| Design system and mockups | 100% | 47 screens, light and dark |
| Backend API and rules | about 97% | Tests pass in 7 packages; what is left needs outside providers |
| App screens (47) | 93.5% | Mean of the per-screen scores below; read from code, not run on a device |
| Verified on a real device | 0% | Web build only, about 20 screens by screenshot |
| Real voice and video | about 50% | Tokens, client, room close, publish control and the LiveKit webhook are written; none of it has run against a LiveKit server |
| Third-party providers | about 10% | Only the OAuth token verifier (server side) and the LiveKit client are real |
| Moderator console | about 95% | Queue, cases, appeals, tickets, legal notices, photo review, clubs, limits, word list and audit log; not hosted |
| Analytics | about 80% | Server records the PRD events with consent; no crash reporting; consent is off by default |
| India compliance in code | about 80% | Deletion, consent records, export, grievance handling, legal-notice queue and one-year retention done; age verification and the lawyer's review are open |
| Hosting, CI and release tooling | about 30% | Migrations, logging, health, shutdown, Dockerfile (never run), CI, storage interface and limit overrides exist; nothing is deployed; no `eas.json` |
| Automated tests | about 65% | Go tests are good; e2e covers Talk, coins, Plus, promotion, clubs and rooms (75 checks); no mobile tests |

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

One is left. The others were fixed and removed from this table; see [ISSUES.md](ISSUES.md).

| Rule | Defect | Where |
| --- | --- | --- |
| 18+ | No platform age signal and no extra verification when signals disagree (issue 028, needs the owner's choice of provider) | `backend/internal/account/onboarding.go` |

## Method

- **Run:** `go vet` and `go test ./...` (pass, 7 packages), `tsc --noEmit`, lint and the web export (pass), the console
  build (pass), and `npm run e2e` against a local API (75 checks pass).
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

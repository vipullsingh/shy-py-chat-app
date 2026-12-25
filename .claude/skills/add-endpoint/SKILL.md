---
name: add-endpoint
description: Add or change a ShyPy backend endpoint or realtime event the right way: contract first, then Go handler, test, and the mobile client type. Use for any change under backend/ that alters what the API accepts or returns.
---

# Add or change an endpoint

1. **Contract first.** Edit `docs/api.md`: method, path, body, result, error codes, and any realtime event. Keep the
   shared object definitions in sync.
2. **Read** `backend/CLAUDE.md` and the PRD rule you are implementing (`docs/screens/<ID>.md`).
3. **Schema.** Need a column or table? Add `backend/internal/db/migrations/NNNN_<what>.sql` (next number). Never edit
   an applied migration.
4. **Handler** in the owning domain package (`account`, `talk`, `community`, `money`, `safety`), registered in that
   package's `Register`. Use `core` helpers: `PathID`, `Blocked`, `Privacy`, `Require`, `Use`, `CheckText`, `Tx`,
   `MoveCoins`, `Notify`, `Briefs`. Numbers come from `app.Cfg.Limits`.
5. **Concurrency.** If two requests could race (accept, spend, join a seat), do it in one transaction with a row lock
   or a guarded `update … where status = …` and check `RowsAffected`.
6. **Test** through HTTP with `coretest.Do` in `<package>/*_test.go`: the happy path, the PRD rule, and the failure
   codes. For races, fire goroutines and assert the invariant.
7. **Mobile.** Update the typed call in `mobile/src/api/<area>.ts`.
8. **Run** `cd backend && gofmt -l . && go vet ./... && go test ./...` and report the result.

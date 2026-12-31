# ShyPy backend (Go)

HTTP + WebSocket API over PostgreSQL. The contract is `../docs/api.md`; product rules are `../ref/ShyPy PRD.md`
(per-screen extracts in `../docs/screens/<ID>.md`). Change the contract first, then code.

## Run and test

- `go run ./cmd/api` — dev mode: embedded PostgreSQL under `.data/` (port 5433), OTP code `123456`, API on `:8080`.
- `go test ./...` — each package starts its own embedded PostgreSQL on a free port (`internal/coretest`).
- `go vet ./... && gofmt -l .` must be clean before you finish.

## Layout

- `cmd/api` — wiring only.
- `internal/core` — shared: `App` (deps, `Route`/`Public`/`Admin`, `Tx`, `Go`, `Every`), tokens, `Briefs`, `Blocked`,
  `Privacy`, `Require` (restrictions), `Use`/`Remaining` (daily limits), `CheckText` (moderation), `Notify`/`PushIfAllowed`,
  `MoveCoins` (ledger), `MediaToken`, `EndMedia`, `ListMedia` (LiveKit).
- `internal/httpx` — errors (`httpx.Err`, `Validation`, `Conflict`, `LimitReached`, `ContentRejected`), `Decode`, `OK`,
  `NoContent`, `NewList`, `Page`/`NextOffset`.
- `internal/realtime` — WebSocket hub (`Send`, `SendMany`, `Publish(channel…)`, `Online`, `Handle`).
- `internal/db` — pool, embedded PostgreSQL, migrations (`migrations/NNNN_name.sql`, embedded).
- Domain packages, each with `Register(ctx, app)`: `account`, `talk`, `community`, `money`, `safety`.
  Domain packages import `core`, never each other. Cross-domain needs go through `core` or SQL.

## Rules

- Handlers are `func(w, r) error`; return `*httpx.Error` for expected failures, any other error becomes a logged 500.
- JSON is camelCase and matches `docs/api.md` exactly. Lists are never `null` (`httpx.NewList`). Times are UTC.
- Validate every path/body ID with `core.PathID` / `core.IsUUID` before SQL.
- The server enforces limits, blocks, privacy and roles. Every number comes from `app.Limits()` (prices from `app.Prices()`) — no magic numbers. Never read `app.Cfg.Limits` or `app.Cfg.Prices` in a handler: those are only the start-up values, without what an admin stored.
- Blocked users never see, find, message or call each other: filter lists with `core.NotBlockedSQL`, check actions with `app.Blocked`.
- State changes that must not race (accepting a request, coins, joining a room seat) run in one transaction with
  row locks (`select … for update`) or a guarded `update … where status='waiting'` checked via `RowsAffected`.
- Final states never change (talk requests: accepted/declined/cancelled/expired). The coin ledger is append-only.
- Side effects (WebSocket fan-out, notifications) happen after commit, via `app.Go` when slow.
- Use goroutines with a `context`, `time.AfterFunc` for timers, and channels/mutexes for in-memory state; every
  in-memory timer must also be recoverable from the database by a periodic sweep (`app.Every`), so a restart loses nothing.
- Never log message text, topic text, notes or audio. Never return phone numbers or emails of other users.
- Schema changes: add a new migration file `internal/db/migrations/NNNN_<what>.sql` (next number); never edit an applied one.
- Tests: table-driven, through the HTTP surface with `coretest.Do`; cover the PRD rule, not the plumbing.

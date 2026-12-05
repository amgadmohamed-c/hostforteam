# Fantasy El Regala — Architecture & Decisions

Status: **Phases 1-10 built (foundation, auth, leagues/players, rule versions, gameweeks/teams/transfers, reservations/matches, scoring, cards/market, leaderboard/awards/notifications, hardening)**. Setup: see SETUP.md. See "Roadmap" for what is not built yet.

## 1. Module breakdown
`src/domain/**` is framework-free, pure TypeScript (no Nest, no Prisma). Nest modules are thin
adapters: controller -> application service (transaction + locking + persistence) -> domain function.
Business rules never live in controllers.

| Module | Status | Notes |
|---|---|---|
| domain/rules | built + tested | typed config, global defaults, override validation, deterministic resolve, snapshot hash |
| domain/squad | built + tested | formation + positional-constraint validation |
| domain/transfers | built + tested | transfer policy, budget math (decimal units) |
| domain/scoring | built + tested | per-position scoring, self-captain, Triple Captain, Bench Boost, rounding |
| prisma (schema + integrity.sql) | schema validated; SQL **not yet executed** | 40-ish models, DB-level invariants |
| health, rules (defaults endpoint) | built | |
| auth | built (Phase 2); DB paths untested | register/login, refresh rotation + reuse detection, email verify, password reset/change, global JWT guard (secure by default, `@Public()` opt-out) |
| users | built | `GET/PATCH /users/me` |
| leagues | built (Phase 3); DB paths untested | create/join by invite code, roles (cap 3 incl. owner), remove/leave, ownership transfer, activate/archive |
| players | built (Phase 3); DB paths untested | CRUD + archive, price/rating/position history, applications, link requests |
| audit | built | written inside the caller's transaction |
| gameweeks + teams + transfers (Phase 5) | built; DB paths untested | gameweek create/open/lock (+ squad snapshots), team creation, transfer service: team row lock, gameweek FOR SHARE vs lock FOR UPDATE, idempotency, ledger |
| reservations + matches (Phase 6) | built; DB paths untested | reservation lifecycle + RSVP, match lifecycle, lineups, append-only stat submissions, confirm -> official stats |
| scoring (Phase 7) | built; DB paths untested | match scoring (versioned, idempotent), gameweek scoring from snapshots, finalize, points read APIs |
| cards + market (Phase 8) | built; DB paths untested | card inventory/activation/cancel, Free Hit restore at lock, Wildcard/Free Hit unlimited transfers, Bench Boost/Triple Captain in scoring; market preview/publish with price history |
| rule versions (Phase 4) | built; DB paths untested | seeds global v1, preview/publish league overrides as immutable versions, auto first version on league activation |
| mail | built | SMTP via `SMTP_URL` (nodemailer); logs links in dev; required in production |
| leaderboard + notifications (Phase 9) | built; DB paths untested | season standings from finalized gameweeks, weekly awards, in-app notification inbox fed by finalize and awards |

## 2. Data model (core relations)
```mermaid
erDiagram
  User ||--o| UserProfile : has
  User ||--o{ LeagueMembership : joins
  League ||--o{ LeagueMembership : has
  League ||--o{ Player : registers
  User |o--o{ Player : "linkedUserId (explicit, unique per league)"
  League ||--o{ FantasyTeam : has
  FantasyTeam ||--o{ FantasySquadSlot : holds
  FantasyTeam ||--o{ Transfer : "append-only ledger"
  League ||--o{ Gameweek : has
  Gameweek }o--|| RuleConfigurationVersion : "frozen rules"
  Gameweek ||--o{ Match : contains
  Match ||--o{ MatchLineup : has
  Match ||--o{ MatchStatistic : "raw stats"
  MatchStatistic ||--o{ PlayerPoints : "scored (versioned)"
  FantasyTeam ||--o{ TeamGameweekPoints : "scored (versioned)"
```
Conventions: money = decimal units (1 credit = 100; player prices and therefore team budgets may be
fractional); points = integer centipoints; multipliers = integer basis points. Historical entities are
archived, not deleted.

## 3. Configuration design
`global defaults -> validated league override -> validated resolved config -> immutable versioned snapshot`.
- Override schema is derived from the base schema (`deepPartial`) and is `.strict()`: unknown keys rejected.
- Validation covers **shape and types only** (numbers where decimals are allowed, integers elsewhere, enums, required fields). Admin rules are authoritative: there are no cross-field policy gates (affordability, threshold/market ordering, formation satisfiability, deadline order), so an admin can publish any values they choose.
- Captain multipliers may be supplied as plain numbers (`captainMultiplier: 2` = x2) or basis points (`captainMultiplierBp: 20000`); they are normalised to integer basis points.
- Every published resolution is stored in `RuleConfigurationVersion` with a canonical SHA-256; DB trigger blocks UPDATE/DELETE.
- A gameweek stores `ruleVersionId`; scoring/transfers read only that version, so old results stay reproducible.
- Applies-to policy: a change creates a new version used by gameweeks created afterwards. An unlocked, not-yet-started gameweek may be re-pointed to the new version by an owner action (audited); locked/finalized gameweeks never are.

## 4. Business rules decided (and where enforced)
- Transfer unit: replacement or buy consumes 1; pure sale consumes 0; initial build/Wildcard/Free Hit unlimited. (`transfer-policy.ts`)
- Transfer rows snapshot prices, budget before/after/delta, rule version, idempotency key; never recomputed; corrections are compensating rows.
- Formation: exactly 5 starters, <=1 substitute; sub unconstrained by positions; constraints checked on starters only.
- Identity: `Player.linkedUserId` unique per league; self-captain = `captain.linkedUserId === team.ownerId`, never names.
- Scoring order: components -> bench filter -> captain effect (replaces, never adds) -> round once -> minus transfer penalty (not multiplied).
- Self-captain x0.5 (configurable bp). Triple Captain on own identity: default **STACK** = 0.5 x 3 = x1.5 (penalty preserved; card cannot bypass it). Alternative `NO_EFFECT`.
- Rounding: half away from zero, integer arithmetic, once per player.

## 5. Concurrency & idempotency strategy (to implement in services)
- Transfers: `SELECT ... FOR UPDATE` on `FantasyTeam` (+ `version` check), re-read gameweek `marketLocked` inside the same transaction so lock-vs-transfer races resolve by committed DB state. `UNIQUE(teamId, idempotencyKey)`.
- Admin limit: trigger takes a row lock on `League` before counting (in `integrity.sql`).
- Scoring: `UNIQUE(matchId, playerId, calculationVersion)` / `UNIQUE(teamId, gameweekId, calculationVersion)`; recalculation inserts a new version and flips `isCurrent`, keeping prior rows.
- Market updates: `UNIQUE(leagueId, periodEnd)` and `UNIQUE(marketUpdateId, playerId)`.
- Cards: `UNIQUE(inventoryId)` on usage = consumed once.
- Notifications: `dedupeKey UNIQUE`.

## 6. Unresolved product decisions (assumptions made are configurable or isolated)
1. **Sell price**: current market price (implemented) vs purchase price. Current-price lets managers profit from price rises.
2. Default point values (`defaults.ts`) are proposals.
3. Triple Captain + self-captain: STACK (default) vs NO_EFFECT.
4. Normal captain bonus x2 default; no auto vice-captain if the captain doesn't play.
5. Multiple matches per gameweek: assumed a player's base points sum across matches; not yet implemented.
6. Free Hit restore mechanics rely on `GameweekSquadSnapshot`; exact UX/ledger entries for the revert are undecided.
7. Whether the owner can re-point an unlocked gameweek to a new rule version (section 3) or only future gameweeks.
8. Stat conflict resolution: independent submissions are stored; who breaks ties (owner? second admin?) is undecided.
9. Ordinary admin permissions beyond the owner-only list are not yet enumerated.

## 6b. Decisions made in Phases 2-3 (change if you disagree)
- Access tokens are stateless JWTs (15 min). Logout/reset revokes the refresh chain; an already-issued access token stays valid until it expires.
- Refresh tokens: opaque, SHA-256 stored, rotated every use. Re-presenting a rotated token revokes the whole family, except within a 10 s grace window (client double-send).
- Email verification is enforced (`@RequireVerifiedEmail()`) for creating a league, joining by invite code, and applying to be a player. Everything else works unverified.
- Forgot-password does not await the email send, so response time can't reveal whether an account exists. Mail failures are logged, never returned to the client.
- Rule publishing: owner only; refuses a no-op republish (`NO_CHANGE`); a new version applies to gameweeks created afterwards (re-pointing an existing gameweek is still open decision #7). Activating a league publishes version 1 from global defaults if none exists.
- Passwords: scrypt (N=2^15), length-first policy (10-128 chars).
- Non-members get 404 (not 403) for league routes so league ids can't be probed. Role checks live in `LeagueAccessGuard`.
- A user who leaves or is removed can rejoin with the invite code (there is no ban state). Their role resets to MEMBER.
- Admins can edit price/rating directly (history + audit rows written). Market-bound validation waits for Phase 4 (rule versions).
- `activate` only flips the status; it should require a published rule version once Phase 4 exists.
- Applicants don't supply position/rating/price; the approving admin does.

## 6c. Decisions made in Phase 5
- Transfers always target the league's single OPEN gameweek (one at a time, enforced when opening). There is no transfer outside an open gameweek, including the initial build.
- Initial build = no gameweek in the league has ever been locked: unlimited, free, not counted. Wildcard/Free Hit will pass `unlimited` later.
- Free transfers do not roll over between gameweeks (the rules schema has no rollover setting).
- Lock vs transfer: transfers take FOR SHARE on the gameweek row, lock takes FOR UPDATE, then re-reads state. A transfer is either fully before the snapshot or rejected.
- Sells refund the CURRENT market price (open decision #1 stays as implemented). Already-owned players that became ineligible/archived remain sellable.
- Gameweek locking is a manual admin action; the transfer deadline is enforced automatically. An auto-lock job belongs with Phase 7.
- Squads are visible only to their owner for now.

## 6d. Decisions made in Phases 6-7
- A player is scored at their PRIMARY position (lineups don't record the position played). Add a per-match position to MatchLineup if a secondary-position player should score at it.
- Stats: submissions are append-only; confirming one creates the official line (revision 1, then +1 per correction). Any admin may confirm any submission, including their own (no two-person rule yet). Conflicting submissions are flagged in the overview, not blocked.
- Consistency checks on stat lines (started matches role, no events without minutes, clean sheet vs conceded, card limits). Goals are not reconciled with the match score.
- Every lineup player needs a confirmed stat line before the match can be scored (unused substitutes: zeros).
- Rescoring: a match score is a new `calculationVersion`; old rows stay with `isCurrent=false`. Correcting a SCORED match flips it to COMPLETED. The gameweek must then be re-scored; finalize refuses stale totals. A FINALIZED gameweek cannot be rescored yet (needs an explicit correction flow).
- Captain: chosen while the gameweek is open; if not chosen, the most recent earlier choice carries over when that player is still in the frozen squad. No captain means no multiplier.
- Cards are not wired: scoring passes no active cards.
- Lineups are admin-only until finalized; members see squads of others only via published totals.
- Gameweek locking and match status changes are manual admin actions (no scheduler yet).

## 6e. Decisions made in Phase 8
- Each team gets one of every ENABLED card when it is created (SEASON_GRANT); admins can grant more. Cards are not per-season-reset yet.
- Card activation, cancellation and captain changes all close at the gameweek's `transferDeadline` (the separate `deadlines.*LockMinutes` rule values are not used yet).
- Free Hit is only allowed before any transfer in the gameweek, and needs a snapshot from an earlier gameweek. That makes the restore exact: previous snapshot = squad to restore, first ledger row's `budgetBeforeUnits` = budget to restore. The restore is audited, not written to the transfer ledger (the ledger needs a player in or out).
- Wildcard and Free Hit cannot be cancelled after transfers were made with them; Bench Boost and Triple Captain can be cancelled until the deadline.
- Selling the captain clears that gameweek's captain pick. Triple Captain with no usable captain at scoring time is dropped and recorded in the breakdown instead of failing the whole gameweek.
- Market: average base centipoints per scored match over a period; rise at or above the upper threshold, fall at or below the lower, by `priceAdjustmentBp` capped by `maxSingleAdjustmentBp`, clamped to min/max price (league bounds win even if that moves a price more than the cap). Ratings do not change automatically (no rule for it).
- Market publish is refused while any gameweek is OPEN, and is all-or-nothing against the previewed prices. Re-previewing marks older previews SUPERSEDED.
- Players with no scored matches in the period are left unchanged.

## 6f. Decisions made in Phase 9
- Season standings = sum of the CURRENT team score of every FINALIZED gameweek. Unfinalized (SCORING) results never appear. Equal totals share a rank (1, 2, 2, 4); inside a tie the higher best-gameweek is listed first, then team id. Movement = previous rank minus current rank, compared with the previous finalized gameweek.
- Rescoring an already finalized gameweek is still not possible, so standings cannot change retroactively.
- Weekly award: one per league per gameweek (existing UNIQUE), admin only, only after the gameweek is finalized, player must belong to the league. Setting it again replaces the winner and is audited with before/after. Awards never touch points.
- Notifications are in-app only (no email, no push). Written inside the same transaction as the event (finalize, award), one row per ACTIVE member, `dedupeKey = type:scope:userId` with skipDuplicates, so retries never duplicate. Members who left are not notified.
- Notification types: GAMEWEEK_RESULTS_PUBLISHED, WEEKLY_AWARD. Not built: transfer-deadline reminders, RSVP reminders, email delivery (these need a scheduler; arrive with Phase 10 or a jobs phase).

## 6g. Decisions made in Phase 10 (hardening)
- `src/bootstrap.ts` holds the HTTP setup (proxy hops, helmet, body limits, CORS, validation, error filter) and is used by both `main.ts` and the tests, so tests exercise the production configuration.
- Every response carries `X-Request-Id` (a well-formed incoming one is kept); error bodies include `requestId` and server logs include it.
- JSON bodies are limited to 100 kB (413 `PAYLOAD_TOO_LARGE`); malformed JSON is a 400. CORS is off unless `CORS_ORIGINS` lists exact origins; wildcard is refused in production.
- A Prisma write conflict/deadlock (P2034) is returned as a retryable 409 `CONCURRENT_UPDATE` instead of a 500. Unknown errors stay a generic 500 and never leak internals.
- Swagger UI is off in production unless `ENABLE_DOCS=true`.
- Container runs as the non-root `node` user with a health check. `prisma migrate deploy` applies only COMMITTED migrations, so `prisma/migrations` (including the integrity migration) must be in git; `npm run db:integrity` creates that migration from `prisma/sql/integrity.sql` without copy/paste.
- CI (`.github/workflows/ci.yml`): prisma validate, typecheck, unit tests, Postgres integration tests, `npm audit` for high-severity production dependencies.
- Postgres integration tests live in `test/integration` (`npm run test:integration`, needs `TEST_DATABASE_URL`; the setup wipes that DB and refuses names without "test"). Written but **not yet run by me**: see SETUP.md.
- Still not done: automatic gameweek locking and scheduled jobs (market updates, reminders), email/push notifications, rescoring after finalize, season reset for cards, per-IP/per-user limits beyond the global throttle and auth routes, metrics/tracing, backups and retention policy for the audit log.

## 7. Roadmap
Phase 2 auth (done) -> 3 leagues/players (done) -> 4 services around rules (done) -> 5 transfer service (done) -> 6 reservations/matches (done) -> 7 scoring jobs (done) -> 8 cards/market (done) -> 9 leaderboards/awards/notifications (done) -> 10 hardening (done, see 6g).
Each service phase must ship with Postgres integration tests (Testcontainers or compose), especially: concurrent purchases, admin cap, scoring idempotency.

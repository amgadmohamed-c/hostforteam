# Fantasy El Regala backend: setup guide (Phases 1-10)

What exists, in the order you should bring it up and check it. Everything is under `/api/v1`; Swagger UI is at `http://localhost:3000/api/docs`.

| Phase | What it gives you | Needs from earlier phases |
|---|---|---|
| 1 Foundation | Nest app, Prisma schema, DB integrity SQL, pure domain logic (rules, squad, transfers, scoring) | none |
| 2 Auth | register/login, refresh rotation, email verify, password reset | 1 |
| 3 Leagues & players | leagues, roles, invite codes, players, applications, link requests | 2 |
| 4 Rule versions | global defaults, per-league overrides, immutable versions | 3 |
| 5 Gameweeks, teams, transfers | gameweek open/lock + snapshots, fantasy teams, transfer ledger, captain | 4 |
| 6 Reservations & matches | reservations + RSVP, matches, lineups, stat submissions and confirmation | 3, 5 |
| 7 Scoring jobs | match scoring, gameweek scoring from frozen squads, finalize/publish | 5, 6 |
| 8 Cards & market | Wildcard / Free Hit / Bench Boost / Triple Captain, price updates from performance | 5, 7 |
| 9 Leaderboard & notifications | season standings, weekly awards, in-app notification inbox | 7 |
| 10 Hardening | request ids, CORS, body limits, retryable DB conflicts, non-root container, CI, Postgres integration tests | all |

> **Honest status:** unit tests pass, but the code that talks to Postgres has **not** been run against a real database. The integration tests in step 9 were written without a database available, so expect to fix fixture details on their first run. Do step 3, the walkthrough in step 6, and step 9 before trusting it.

## 1. Prerequisites
- Node 20+, npm, Docker (for Postgres), `curl` and `jq` for the walkthrough.

## 2. Configure
```bash
cp .env.example .env
```
The defaults work for local dev. Things to know:
- `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`: at least 32 characters and different from each other. The `dev-only-` values are **rejected when `NODE_ENV=production`**. Generate real ones with `openssl rand -base64 48`.
- `SMTP_URL` empty = emails are **not sent**; the verification/reset link is printed in the server console instead (dev only). Production refuses to boot without `SMTP_URL` (for example `smtps://user:pass@smtp.example.com:465`).
- `APP_BASE_URL`: where your web app lives. Email links look like `APP_BASE_URL/verify-email?token=...` and `/reset-password?token=...`. Your frontend reads the token and POSTs it to the API.
- `CORS_ORIGINS`: comma-separated exact browser origins (your web app). Empty = CORS off. `*` is refused in production. `ENABLE_DOCS=true` serves Swagger UI in production (off by default).
- `TRUST_PROXY`: set to the number of reverse proxies in front of the app (usually 1 in production), otherwise rate limiting sees the proxy's IP.

## 3. Database (Phase 1)
```bash
docker compose up -d db
npm install
npx prisma generate
npx prisma migrate dev --name init   # creates all tables
npm run db:integrity                 # creates the *_integrity migration and fills it from prisma/sql/integrity.sql
npx prisma migrate dev               # applies it
```
**Commit `prisma/migrations/`.** The Docker image runs `prisma migrate deploy`, which applies only committed migrations.

`integrity.sql` adds what Prisma can't express: non-negative budgets, one owner per league, max 3 admins, max 5 starters, one pending application/link request, and append-only tables (transfers, audit log, rule versions).

If you already applied an earlier copy of `integrity.sql`, only one statement is new (`one_pending_link_request`). Put just that into a new `--create-only` migration instead of re-running the file.

## 4. Run
```bash
npm run start:dev      # http://localhost:3000/api/docs
npm test               # unit + wiring tests (no DB needed)
npm run typecheck      # tsc over src and test
```
Check `GET /api/v1/health` (liveness) and `GET /api/v1/health/ready` (needs the DB).

## 5. How each phase behaves

**Phase 2 (auth).** Every route needs a Bearer token unless marked public. Access tokens last 15 minutes. Refresh tokens rotate on every use; sending an old one again revokes that whole login. Verifying your email is required to create a league, join with an invite code, or apply to be a player.

**Phase 3 (leagues).** Roles are OWNER, ADMIN, MEMBER (max 3 owner+admins). Non-members get 404 for league routes. A league starts as DRAFT.

**Phase 4 (rules).** The first rules request seeds global rule version 1 from code defaults. The owner publishes overrides with `PUT /leagues/:id/rules/overrides`; each publish is an immutable new version. Activating a league publishes version 1 automatically if none exists.

**Phase 5 (play).** Order matters:
1. Owner activates the league.
2. An admin creates a gameweek (it freezes the **current** rule version) and opens it. Only one gameweek can be OPEN at a time.
3. Members create a team (budget comes from the rules) and make transfers against the open gameweek.
4. Until the first lock anywhere in the league, transfers are free and uncounted (initial squad build). After that, the free allowance and the point penalty from the rules apply.
5. An admin locks the gameweek: the market closes and every squad is frozen into a snapshot. Locking is manual for now; the transfer deadline is enforced automatically.
6. Members pick a captain with `PUT /teams/me/captain` while the gameweek is open. If they don't, last gameweek's captain carries over (if still in the squad).

**Phase 6 (matches).** Admins create reservations (DRAFT, then publish); players linked to an account RSVP IN / NOT_SURE / OUT before the deadline. A match belongs to a gameweek and moves SCHEDULED, LINEUP_FINALIZED, IN_PROGRESS, COMPLETED, SCORED (or CANCELLED). Lineups are five starters (plus at most one substitute) per side and are hidden from members until finalized. Stats are entered as append-only **submissions**; an admin **confirms** one submission per player to make it official. Confirming a correction on an already scored match moves it back to COMPLETED so it must be rescored.

**Phase 8 (cards and market).**
- *Cards.* Every new team gets one of each card the league's rules enable. Activate with `POST /teams/me/cards/activate {type, idempotencyKey}` while a gameweek is open and before its deadline; cancel with `POST /teams/me/cards/:usageId/cancel`. Limits come from the rules (`maxActivePerGameweek`, `incompatiblePairs`). Admins can grant extra cards with `POST /teams/:teamId/cards`.
  - **Wildcard / Free Hit:** unlimited, penalty-free transfers that gameweek (the budget still applies). Neither can be cancelled after transfers were made with it.
  - **Free Hit:** needs a previous gameweek's squad and must be activated **before any transfer** that gameweek. When the gameweek is locked, scoring uses the Free Hit squad, then the team is put back to its previous squad and budget.
  - **Bench Boost:** the substitute's points count. **Triple Captain:** needs a captain chosen first; uses the triple multiplier.
- *Market.* After matches are scored, an admin runs `POST /market/updates/preview` (period defaults to "since the last published update"). Players averaging at or above the upper threshold rise, at or below the lower threshold fall, by the rules' percentage, within min and max price. Review `proposals`, then `POST /market/updates/:id/publish`. Publishing is refused while a gameweek is open and if any price changed since the preview. Price history is at `GET /players/:id/price-history`.

**Phase 9 (leaderboard, awards, notifications).**
- `GET /leagues/:id/leaderboard[?upToGameweek=N]`: season standings from finalized gameweeks only; ties share a rank; `movement` is rank change since the previous gameweek.
- `PUT /leagues/:id/gameweeks/:gw/award {playerId, reason}` (admin, after finalize) sets or replaces the weekly award; `GET /leagues/:id/awards` lists them.
- `GET /notifications[?unreadOnly=true&limit=20&cursor=ID]`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all`. Finalizing a gameweek and setting an award notify every active member. In-app only; no email yet.

**Phase 7 (scoring).** Three admin steps, in order:
1. `POST /matches/:id/score` for every completed match (needs a confirmed stat line for every lineup player; an unused substitute gets all zeros). Safe to repeat: a scored match just replays, and a correction creates a new calculation version while keeping the old one.
2. `POST /gameweeks/:id/score` once every non-cancelled match is scored. It uses the frozen squad snapshot, the captain and the transfer penalties. Can be re-run until finalized.
3. `POST /gameweeks/:id/finalize` publishes results. It refuses if player points changed after the last gameweek calculation. Members then see totals at `GET /gameweeks/:id/points`; each manager can see their own breakdown earlier at `.../points/me`.

## 6. End-to-end walkthrough (copy/paste)
Needs `jq`. The base URL and a helper:
```bash
B=http://localhost:3000/api/v1
H='Content-Type: application/json'
```

**Register and verify (watch the server console for the link).**
```bash
R=$(curl -s -X POST $B/auth/register -H "$H" -d '{"email":"owner@example.com","password":"a-long-test-password","displayName":"Owner"}')
TOKEN=$(echo $R | jq -r .accessToken); A="Authorization: Bearer $TOKEN"
# The server log prints: [dev mail] Verify your email -> owner@example.com: http://localhost:5173/verify-email?token=XXXX
curl -s -X POST $B/auth/verify-email -H "$H" -d '{"token":"XXXX"}'
```

**League, rules, activation.**
```bash
L=$(curl -s -X POST $B/leagues -H "$H" -H "$A" -d '{"name":"Sunday Five-a-side"}')
LID=$(echo $L | jq -r .id); echo $L | jq -r .inviteCode      # share this code with members
curl -s $B/leagues/$LID/rules -H "$A" | jq .version,.published   # 0 / false before the first publish
curl -s -X POST $B/leagues/$LID/activate -H "$A"                  # also publishes rules v1
```
Optional: change a rule first with `PUT $B/leagues/$LID/rules/overrides -d '{"overrides":{"transfers":{"freeTransfersPerGameweek":2}}}'` (preview with `POST .../rules/preview`).

**Players (admin).** Prices are decimal units (1 credit = 100; `10.5` is allowed); ratings are hundredths (650 = 6.50).
```bash
P=()
for n in $(seq 1 12); do
  P+=($(curl -s -X POST $B/leagues/$LID/players -H "$H" -H "$A" \
    -d "{\"name\":\"Player $n\",\"primaryPosition\":\"MID\",\"ratingCenti\":600,\"priceUnits\":1000}" | jq -r .id))
done
echo ${P[@]}    # 12 ids: ${P[0]} ... ${P[11]}
```

**Gameweek.**
```bash
GW=$(curl -s -X POST $B/leagues/$LID/gameweeks -H "$H" -H "$A" \
  -d "{\"startsAt\":\"$(date -u -d '+2 days' +%FT%TZ)\",\"endsAt\":\"$(date -u -d '+3 days' +%FT%TZ)\",\"transferDeadline\":\"$(date -u -d '+1 day' +%FT%TZ)\"}" | jq -r .id)
curl -s -X POST $B/leagues/$LID/gameweeks/$GW/open -H "$A"
```
(macOS: replace `date -u -d '+2 days'` with `date -u -v+2d`.)

**Team and transfers.**
```bash
curl -s -X POST $B/leagues/$LID/teams -H "$H" -H "$A" -d '{"name":"Owner FC"}'
curl -s -X POST $B/leagues/$LID/teams/me/transfers -H "$H" -H "$A" \
  -d "{\"idempotencyKey\":\"$(uuidgen)\",\"playerInId\":\"${P[0]}\"}"      # 201
# Retry with the SAME key returns 200 and the same row; it is never applied twice.
curl -s $B/leagues/$LID/teams/me -H "$A" | jq             # squad, budget, transfers used
curl -s $B/leagues/$LID/teams/me/transfers -H "$A" | jq   # ledger
```
To replace a player: send both `playerOutId` and `playerInId` (the newcomer takes the outgoing player's slot). To sell: send only `playerOutId`.

Buy the other four starters (`${P[1]}` to `${P[4]}`, each with its own new idempotencyKey), then pick a captain:
```bash
curl -s -X PUT $B/leagues/$LID/teams/me/captain -H "$H" -H "$A" -d "{\"playerId\":\"${P[0]}\"}"
```

**Lock.**
```bash
curl -s -X POST $B/leagues/$LID/gameweeks/$GW/lock -H "$A"    # squads frozen; further transfers get MARKET_LOCKED
```

**Reservation (optional).**
```bash
RES=$(curl -s -X POST $B/leagues/$LID/reservations -H "$H" -H "$A" \
  -d "{\"title\":\"Thursday game\",\"location\":\"Court 3\",\"timezone\":\"Africa/Cairo\",\"startsAt\":\"$(date -u -d '+2 days' +%FT%TZ)\",\"rsvpDeadline\":\"$(date -u -d '+1 day' +%FT%TZ)\"}" | jq -r .id)
curl -s -X POST $B/leagues/$LID/reservations/$RES/publish -H "$A"
```
RSVP needs a player linked to your account (an admin can create one with `linkedUserId`, or approve an application).

**Match, lineup, stats, scoring.**
```bash
M=$(curl -s -X POST $B/leagues/$LID/matches -H "$H" -H "$A" \
  -d "{\"gameweekId\":\"$GW\",\"scheduledAt\":\"$(date -u -d '+2 days' +%FT%TZ)\"}" | jq -r .id)
curl -s -X PUT $B/leagues/$LID/matches/$M/lineup -H "$H" -H "$A" -d "{
  \"sideA\":{\"starters\":[\"${P[0]}\",\"${P[1]}\",\"${P[2]}\",\"${P[3]}\",\"${P[4]}\"]},
  \"sideB\":{\"starters\":[\"${P[5]}\",\"${P[6]}\",\"${P[7]}\",\"${P[8]}\",\"${P[9]}\"]}}"
for step in finalize-lineup start; do curl -s -X POST $B/leagues/$LID/matches/$M/$step -H "$A" >/dev/null; done
curl -s -X POST $B/leagues/$LID/matches/$M/complete -H "$H" -H "$A" -d '{"scoreA":3,"scoreB":1}'

# one stat line per lineup player: submit, then confirm that submission
for id in "${P[@]:0:10}"; do
  SUB=$(curl -s -X POST $B/leagues/$LID/matches/$M/statistics/submissions -H "$H" -H "$A" -d "{\"playerId\":\"$id\",
    \"stats\":{\"minutesPlayed\":40,\"started\":true,\"goals\":1,\"assists\":0,\"cleanSheet\":false,\"saves\":0,\"penaltiesSaved\":0,
    \"goalsConceded\":1,\"defensiveContributions\":0,\"yellowCards\":0,\"redCards\":0,\"ownGoals\":0}}" | jq -r .submissionId)
  curl -s -X POST $B/leagues/$LID/matches/$M/statistics/confirm -H "$H" -H "$A" -d "{\"submissionId\":\"$SUB\"}" >/dev/null
done

curl -s -X POST $B/leagues/$LID/matches/$M/score -H "$A"                      # player points
curl -s -X POST $B/leagues/$LID/gameweeks/$GW/score -H "$A"                   # team totals
curl -s -X POST $B/leagues/$LID/gameweeks/$GW/finalize -H "$A"                # publish
curl -s $B/leagues/$LID/gameweeks/$GW/points -H "$A" | jq                     # ranking
curl -s $B/leagues/$LID/gameweeks/$GW/points/me -H "$A" | jq                  # your breakdown
```

**Cards (gameweek 2 onward).** Create and open a second gameweek after finalizing the first, then:
```bash
curl -s -X POST $B/leagues/$LID/teams/me/cards/activate -H "$H" -H "$A" -d "{\"type\":\"BENCH_BOOST\",\"idempotencyKey\":\"$(uuidgen)\"}"
curl -s $B/leagues/$LID/teams/me/cards -H "$A" | jq     # what you have left
```
Free Hit and Wildcard follow the same call; after Free Hit you may swap players freely, and your real squad returns when the gameweek locks.

**Market (between gameweeks: no gameweek may be open).**
```bash
MU=$(curl -s -X POST $B/leagues/$LID/market/updates/preview -H "$H" -H "$A" -d '{}' | tee /dev/stderr | jq -r .id)
curl -s -X POST $B/leagues/$LID/market/updates/$MU/publish -H "$A"
```

**A second user joins.** Register and verify another account, then `POST $B/leagues/join -d '{"inviteCode":"CODE"}'`. They can `POST /leagues/:id/applications` to ask to become a player (an admin approves with a position, rating and price), or `POST /leagues/:id/players/:playerId/link-requests` to claim an existing player.

## 7. Common errors
| Response | Meaning |
|---|---|
| 401 `TOKEN_MISSING` / `TOKEN_INVALID` | no or expired access token; call `/auth/refresh` |
| 403 `EMAIL_NOT_VERIFIED` | verify the email first (`/auth/resend-verification` sends a fresh link) |
| 404 `LEAGUE_NOT_FOUND` | wrong id, or you are not an active member |
| 409 `NO_OPEN_GAMEWEEK` / `MARKET_LOCKED` / `DEADLINE_PASSED` | gameweek not open, locked, or past its transfer deadline |
| 409 `GAMEWEEK_ALREADY_OPEN` | lock the current open gameweek first |
| 409 `LEAGUE_NOT_ACTIVE` | activate the league before creating gameweeks or teams |
| 409 `NO_CARD_AVAILABLE` / `CARD_LIMIT` / `CARD_INCOMPATIBLE` | no unused card of that type, or the rules forbid it this gameweek |
| 409 `FREE_HIT_AFTER_TRANSFERS` / `FREE_HIT_UNAVAILABLE` | activate Free Hit before any transfer; it also needs a previous gameweek |
| 409 `CAPTAIN_REQUIRED` | choose a captain before activating Triple Captain |
| 409 `GAMEWEEK_OPEN` | lock the open gameweek before publishing a market update |
| 409 `STALE_PREVIEW` | a price changed since the preview; preview again |
| 409 `STATS_MISSING` (422) | a lineup player has no confirmed stat line; details list the player ids |
| 409 `MATCHES_NOT_SCORED` | score or cancel every match before scoring the gameweek / after a stat correction |
| 409 `STALE_TEAM_POINTS` | player points changed after the last gameweek calculation; re-run `/gameweeks/:id/score` |
| 422 `LINEUP_INVALID` / `STATS_INCONSISTENT` | wrong player counts, a player twice, or an impossible stat line (details list every problem) |
| 409 `RSVP_DEADLINE_PASSED` / 403 `NO_LINKED_PLAYER` | RSVP closed, or your account isn't linked to a player |
| 422 `INSUFFICIENT_BUDGET` | the transfer would take the budget below zero |
| 422 `SQUAD_INVALID` / `SQUAD_FULL` | formation limits or position constraints violated; sell first |
| 409 `IDEMPOTENCY_MISMATCH` | that key was already used for a different transfer |
| 409 `RESULTS_NOT_PUBLISHED` | awards need a FINALIZED gameweek |
| 404 `NOTIFICATION_NOT_FOUND` | not your notification, or wrong id |
| 429 | rate limit (auth routes allow about 5 requests/minute per IP) |

## 8. Not built yet (don't expect these to work)
Starter/substitute swaps without a transfer, viewing other teams' squads, rating changes from the market, automatic (scheduled) market updates, email/push notifications and deadline reminders, "change email", automatic gameweek locking, rescoring after a gameweek is finalized, an admin/stat-entry UI.

## 9. Integration tests (Phase 10)
```bash
docker compose --profile test up -d db-test
export TEST_DATABASE_URL='postgresql://postgres:1234@localhost:5433/fantasy_test?schema=public'
npm run test:integration
```
The setup **wipes** that database (it refuses any name without "test") and rebuilds it from the schema plus `integrity.sql`. Covered: budget race on one team, same idempotency key at once, transfer vs gameweek lock, the admin cap, ownership transfer vs promotion, concurrent refresh-token use, two simultaneous match scores. **These were written without a database available, so expect to fix fixture details on the first run.** Remaining ones are `it.todo` in the same file.

## 10. Before you rely on it
Write Postgres integration tests (Testcontainers or the compose DB) for: two concurrent transfers by one team, transfer vs gameweek lock, same idempotency key sent twice at once, two admins approving the same application, two simultaneous `score` calls on one match, card activation racing a gameweek lock, a Free Hit restore, publishing a market update while an admin edits a price, confirming stats while a match is being scored, concurrent refresh-token use, the admin cap, ownership transfer, two concurrent finalizes (notification dedupe), and two admins setting the same award. These are the places where the in-memory tests can't prove correctness.

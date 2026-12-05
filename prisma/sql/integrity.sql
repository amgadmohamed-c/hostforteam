-- Apply as a migration AFTER the Prisma init migration:
--   npx prisma migrate dev --name init
--   npx prisma migrate dev --create-only --name integrity   (paste this file in)
-- Covers invariants Prisma cannot express. NOT yet executed against a live
-- Postgres in this repo's CI: run the integration suite (Phase 10) before trusting.

-- Non-negative virtual money
ALTER TABLE "FantasyTeam" ADD CONSTRAINT team_budget_nonneg CHECK ("budgetUnits" >= 0);
ALTER TABLE "Player"      ADD CONSTRAINT player_price_nonneg CHECK ("priceUnits" >= 0);
ALTER TABLE "Player"      ADD CONSTRAINT player_rating_nonneg CHECK ("ratingCenti" >= 0);
ALTER TABLE "Player"      ADD CONSTRAINT player_positions_differ
  CHECK ("secondaryPosition" IS NULL OR "secondaryPosition" <> "primaryPosition");
ALTER TABLE "Transfer"    ADD CONSTRAINT transfer_budget_after_nonneg CHECK ("budgetAfterUnits" >= 0);
ALTER TABLE "Transfer"    ADD CONSTRAINT transfer_delta_consistent
  CHECK (round(("budgetAfterUnits" - "budgetBeforeUnits")::numeric, 6) = round("budgetDeltaUnits"::numeric, 6));
ALTER TABLE "Transfer"    ADD CONSTRAINT transfer_has_player
  CHECK ("playerInId" IS NOT NULL OR "playerOutId" IS NOT NULL);

-- Exactly one owner per league
CREATE UNIQUE INDEX one_owner_per_league ON "LeagueMembership" ("leagueId") WHERE role = 'OWNER';

-- At most one PENDING application per user+league
CREATE UNIQUE INDEX one_pending_application ON "PlayerApplication" ("leagueId", "userId") WHERE status = 'PENDING';

-- At most one PENDING link request per (player, user)
CREATE UNIQUE INDEX one_pending_link_request ON "PlayerLinkRequest" ("playerId", "userId") WHERE status = 'PENDING';

-- One substitute per fantasy team / per match side
CREATE UNIQUE INDEX one_fantasy_substitute ON "FantasySquadSlot" ("teamId") WHERE slot = 'SUBSTITUTE';
CREATE UNIQUE INDEX one_match_substitute   ON "MatchLineup" ("matchTeamId") WHERE role = 'SUBSTITUTE';

-- At most 3 admins (OWNER + ADMIN) per league. The row lock on League
-- serialises concurrent appointments so the count check cannot race.
CREATE OR REPLACE FUNCTION enforce_admin_limit() RETURNS trigger AS $$
DECLARE admin_count int;
BEGIN
  IF NEW.role IN ('OWNER','ADMIN') THEN
    PERFORM 1 FROM "League" WHERE id = NEW."leagueId" FOR UPDATE;
    SELECT count(*) INTO admin_count FROM "LeagueMembership"
      WHERE "leagueId" = NEW."leagueId" AND role IN ('OWNER','ADMIN')
        AND id <> NEW.id AND "leftAt" IS NULL;
    IF admin_count >= 3 THEN
      RAISE EXCEPTION 'league admin limit (3 incl. owner) exceeded' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_admin_limit BEFORE INSERT OR UPDATE OF role ON "LeagueMembership"
  FOR EACH ROW EXECUTE FUNCTION enforce_admin_limit();

-- At most 5 starters per fantasy team / per match side
CREATE OR REPLACE FUNCTION enforce_starter_limit() RETURNS trigger AS $$
DECLARE n int;
BEGIN
  -- NEW.slot and NEW.role live on different tables, so each access is nested
  -- behind its own branch: a shared trigger function must never resolve a field
  -- the firing table lacks (plpgsql reports `column "new" does not exist`).
  IF TG_TABLE_NAME = 'FantasySquadSlot' THEN
    IF NEW.slot = 'STARTER' THEN
      PERFORM 1 FROM "FantasyTeam" WHERE id = NEW."teamId" FOR UPDATE;
      SELECT count(*) INTO n FROM "FantasySquadSlot"
        WHERE "teamId" = NEW."teamId" AND slot = 'STARTER' AND id <> NEW.id;
      IF n >= 5 THEN RAISE EXCEPTION 'max 5 starters per squad' USING ERRCODE = '23514'; END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'MatchLineup' THEN
    IF NEW.role = 'STARTER' THEN
      PERFORM 1 FROM "MatchTeam" WHERE id = NEW."matchTeamId" FOR UPDATE;
      SELECT count(*) INTO n FROM "MatchLineup"
        WHERE "matchTeamId" = NEW."matchTeamId" AND role = 'STARTER' AND id <> NEW.id;
      IF n >= 5 THEN RAISE EXCEPTION 'max 5 starters per match side' USING ERRCODE = '23514'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_squad_starters BEFORE INSERT OR UPDATE OF slot ON "FantasySquadSlot"
  FOR EACH ROW EXECUTE FUNCTION enforce_starter_limit();
CREATE TRIGGER trg_lineup_starters BEFORE INSERT OR UPDATE OF role ON "MatchLineup"
  FOR EACH ROW EXECUTE FUNCTION enforce_starter_limit();

-- Immutable / append-only tables
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '55000';
END $$ LANGUAGE plpgsql;
-- GlobalRuleConfiguration.isActive is the one mutable flag, so it is not locked wholesale.
CREATE TRIGGER trg_immutable_rule_version BEFORE UPDATE OR DELETE ON "RuleConfigurationVersion"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_immutable_override BEFORE UPDATE OR DELETE ON "LeagueRuleOverride"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_immutable_transfer BEFORE UPDATE OR DELETE ON "Transfer"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER trg_immutable_audit BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

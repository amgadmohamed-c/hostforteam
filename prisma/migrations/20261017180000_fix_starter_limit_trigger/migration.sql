-- enforce_starter_limit() was shared by the FantasySquadSlot and MatchLineup
-- triggers but referenced NEW.slot / NEW.role in one boolean expression. When it
-- fired on MatchLineup (which has no `slot` column) plpgsql failed to resolve the
-- field and every lineup insert failed with `column "new" does not exist`.
-- Nested branches keep each field access on the table that actually owns it.
CREATE OR REPLACE FUNCTION enforce_starter_limit() RETURNS trigger AS $$
DECLARE n int;
BEGIN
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

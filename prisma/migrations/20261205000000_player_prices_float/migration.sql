-- Player prices are editable as decimals from the admin API, so prices and the
-- budget/transfer ledgers that carry them must store fractional units.

ALTER TABLE "Player"              ALTER COLUMN "priceUnits"       TYPE DOUBLE PRECISION;
ALTER TABLE "PlayerPriceHistory"  ALTER COLUMN "oldPriceUnits"    TYPE DOUBLE PRECISION;
ALTER TABLE "PlayerPriceHistory"  ALTER COLUMN "newPriceUnits"    TYPE DOUBLE PRECISION;

ALTER TABLE "FantasyTeam"          ALTER COLUMN "budgetUnits"      TYPE DOUBLE PRECISION;
ALTER TABLE "Transfer"             ALTER COLUMN "priceInUnits"     TYPE DOUBLE PRECISION;
ALTER TABLE "Transfer"             ALTER COLUMN "priceOutUnits"    TYPE DOUBLE PRECISION;
ALTER TABLE "Transfer"             ALTER COLUMN "budgetBeforeUnits" TYPE DOUBLE PRECISION;
ALTER TABLE "Transfer"             ALTER COLUMN "budgetAfterUnits" TYPE DOUBLE PRECISION;
ALTER TABLE "Transfer"             ALTER COLUMN "budgetDeltaUnits" TYPE DOUBLE PRECISION;

-- Exact float equality is unsafe: compare the delta with a small tolerance.
ALTER TABLE "Transfer" DROP CONSTRAINT IF EXISTS transfer_delta_consistent;
ALTER TABLE "Transfer" ADD CONSTRAINT transfer_delta_consistent
  CHECK (round(("budgetAfterUnits" - "budgetBeforeUnits")::numeric, 6) = round("budgetDeltaUnits"::numeric, 6));

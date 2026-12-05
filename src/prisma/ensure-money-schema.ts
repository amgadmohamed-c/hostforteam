import { Logger } from '@nestjs/common';
import { PrismaService } from './prisma.service';

const log = new Logger('Schema');

/**
 * Deployment backstop: some hosts start `dist/main.js` directly, so
 * `prisma migrate deploy` never runs and an old integer money column keeps
 * rejecting decimal prices with a 500. The migration is idempotent; this only
 * runs the ALTERs when the column is still an integer type.
 */
export async function ensureMoneyColumnsAreFloats(prisma: PrismaService): Promise<void> {
  const rows = await prisma.$queryRawUnsafe<Array<{ data_type: string }>>(
    `SELECT data_type FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = 'Player' AND column_name = 'priceUnits'`,
  );
  const current = rows[0]?.data_type;
  if (!current || current === 'double precision') return;

  log.warn(`Player.priceUnits is ${current}; upgrading money columns to double precision`);
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`ALTER TABLE "Player" ALTER COLUMN "priceUnits" TYPE DOUBLE PRECISION`),
    prisma.$executeRawUnsafe(`ALTER TABLE "PlayerPriceHistory" ALTER COLUMN "oldPriceUnits" TYPE DOUBLE PRECISION`),
    prisma.$executeRawUnsafe(`ALTER TABLE "PlayerPriceHistory" ALTER COLUMN "newPriceUnits" TYPE DOUBLE PRECISION`),
    prisma.$executeRawUnsafe(`ALTER TABLE "FantasyTeam" ALTER COLUMN "budgetUnits" TYPE DOUBLE PRECISION`),
    prisma.$executeRawUnsafe(`ALTER TABLE "Transfer" ALTER COLUMN "priceInUnits" TYPE DOUBLE PRECISION`),
    prisma.$executeRawUnsafe(`ALTER TABLE "Transfer" ALTER COLUMN "priceOutUnits" TYPE DOUBLE PRECISION`),
    prisma.$executeRawUnsafe(`ALTER TABLE "Transfer" ALTER COLUMN "budgetBeforeUnits" TYPE DOUBLE PRECISION`),
    prisma.$executeRawUnsafe(`ALTER TABLE "Transfer" ALTER COLUMN "budgetAfterUnits" TYPE DOUBLE PRECISION`),
    prisma.$executeRawUnsafe(`ALTER TABLE "Transfer" ALTER COLUMN "budgetDeltaUnits" TYPE DOUBLE PRECISION`),
    prisma.$executeRawUnsafe(`ALTER TABLE "Transfer" DROP CONSTRAINT IF EXISTS transfer_delta_consistent`),
    prisma.$executeRawUnsafe(
      `ALTER TABLE "Transfer" ADD CONSTRAINT transfer_delta_consistent
       CHECK (round(("budgetAfterUnits" - "budgetBeforeUnits")::numeric, 6) = round("budgetDeltaUnits"::numeric, 6))`,
    ),
  ]);
  log.warn('Money columns upgraded; decimal player prices are now accepted');
}

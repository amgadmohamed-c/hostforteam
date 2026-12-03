import { Prisma } from '@prisma/client';

export const isUniqueViolation = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** Backstop: the DB trigger in integrity.sql raises this if a race slipped past the service-level check. */
export const isAdminLimitViolation = (e: unknown): boolean =>
  e instanceof Error && /league admin limit/i.test(e.message);

/** Row lock on a league; serialises membership/role changes (same lock the DB trigger takes). */
export async function lockLeague(tx: Prisma.TransactionClient, leagueId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "League" WHERE id = ${leagueId}::uuid FOR UPDATE`;
}

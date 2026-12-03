import { execSync } from 'child_process';

/**
 * Rebuilds the TEST database from schema.prisma + prisma/sql/integrity.sql, so the triggers, partial unique
 * indexes and CHECK constraints the tests rely on are really there. `db push --force-reset` WIPES the database,
 * so this refuses to run unless the database name contains "test".
 */
export default async function globalSetup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set (e.g. postgresql://postgres:1234@localhost:5433/fantasy_test?schema=public)');
  const dbName = new URL(url).pathname.replace(/^\//, '');
  if (!/test/i.test(dbName)) throw new Error(`Refusing to reset database "${dbName}": its name must contain "test"`);
  const env = { ...process.env, DATABASE_URL: url };
  execSync('npx prisma db push --force-reset --skip-generate --accept-data-loss', { stdio: 'inherit', env });
  execSync('npx prisma db execute --file prisma/sql/integrity.sql --schema prisma/schema.prisma', { stdio: 'inherit', env });
}

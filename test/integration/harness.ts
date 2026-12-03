import { randomUUID } from 'crypto';
import { Test, TestingModule } from '@nestjs/testing';
import type { PrismaService } from '../../src/prisma/prisma.service';

/** Boots the REAL application module against TEST_DATABASE_URL and exposes its services (no HTTP layer). */
export async function boot() {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL as string;
  process.env.JWT_ACCESS_SECRET = 'a'.repeat(40);
  process.env.JWT_REFRESH_SECRET = 'b'.repeat(40);
  process.env.NODE_ENV = 'test';
  // env is validated when AppModule is evaluated, so import only after setting it
  const { AppModule } = await import('../../src/app.module');
  const mod: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
  await mod.init();
  const get = <T>(cls: new (...a: any[]) => T): T => mod.get(cls, { strict: false });
  const [
    { PrismaService }, { LeaguesService }, { PlayersService }, { GameweeksService }, { TeamsService },
    { TransfersService }, { MatchesService }, { StatsService }, { ScoringService }, { AuthService },
  ] = await Promise.all([
    import('../../src/prisma/prisma.service'), import('../../src/leagues/leagues.service'), import('../../src/players/players.service'),
    import('../../src/gameweeks/gameweeks.service'), import('../../src/teams/teams.service'), import('../../src/teams/transfers.service'),
    import('../../src/matches/matches.service'), import('../../src/matches/stats.service'), import('../../src/scoring/scoring.service'),
    import('../../src/auth/auth.service'),
  ]);
  const prisma = get(PrismaService) as PrismaService;
  const s = {
    prisma,
    leagues: get(LeaguesService), players: get(PlayersService), gameweeks: get(GameweeksService), teams: get(TeamsService),
    transfers: get(TransfersService), matches: get(MatchesService), stats: get(StatsService), scoring: get(ScoringService), auth: get(AuthService),
  };

  const days = (n: number) => new Date(Date.now() + n * 86_400_000);

  async function user(label = 'u') {
    return prisma.user.create({ data: { email: `${label}-${randomUUID()}@test.local`, passwordHash: 'x', emailVerifiedAt: new Date() } });
  }
  /** Active league with an owner, `members` extra members, and `players` real players (price = `price` units). */
  async function league(opts: { members?: number; players?: number; price?: number } = {}) {
    const owner = await user('owner');
    const l = await s.leagues.create(owner.id, { name: `League ${randomUUID().slice(0, 8)}` });
    await s.leagues.activate(l.id, owner.id);
    const members = [];
    for (let i = 0; i < (opts.members ?? 0); i++) {
      const u = await user('member');
      await s.leagues.join(u.id, l.inviteCode);
      members.push(u);
    }
    const players = [];
    for (let i = 0; i < (opts.players ?? 0); i++) {
      const p = await s.players.create(l.id, owner.id, { name: `Player ${i + 1}`, primaryPosition: 'MID', ratingCenti: 600, priceUnits: 1000 });
      if (opts.price !== undefined) await prisma.player.update({ where: { id: p.id }, data: { priceUnits: opts.price } });
      players.push(p);
    }
    return { league: l, owner, members, players };
  }
  async function openGameweek(leagueId: string, ownerId: string) {
    const gw = await s.gameweeks.create(leagueId, ownerId, { startsAt: days(2), endsAt: days(3), transferDeadline: days(1) });
    await s.gameweeks.open(leagueId, ownerId, gw.id);
    return gw;
  }
  async function team(leagueId: string, userId: string) {
    return s.teams.create(leagueId, userId, `Team ${randomUUID().slice(0, 6)}`);
  }
  const key = () => randomUUID();
  return { ...s, mod, user, league, openGameweek, team, key, days, close: () => mod.close() };
}
export type Harness = Awaited<ReturnType<typeof boot>>;

/** Runs the same async action N times truly in parallel and returns every outcome. */
export const race = <T>(fns: Array<() => Promise<T>>) => Promise.allSettled(fns.map((f) => f()));
export const rejectedCodes = (r: PromiseSettledResult<unknown>[]) => r.filter((x): x is PromiseRejectedResult => x.status === 'rejected').map((x) => (x.reason as { code?: string }).code ?? String(x.reason));
export const fulfilled = <T>(r: PromiseSettledResult<T>[]) => r.filter((x): x is PromiseFulfilledResult<T> => x.status === 'fulfilled').map((x) => x.value);

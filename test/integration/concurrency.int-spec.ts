import { DomainError } from '../../src/domain/errors';
import { boot, fulfilled, Harness, race, rejectedCodes } from './harness';

let h: Harness;
beforeAll(async () => { h = await boot(); });
afterAll(async () => h?.close());

describe('transfers', () => {
  it('two concurrent buys that cannot both be afforded: exactly one wins, budget never goes negative', async () => {
    const { league, owner, players } = await h.league({ players: 2 });
    await h.openGameweek(league.id, owner.id);
    const t = await h.team(league.id, owner.id);
    const price = Math.ceil(t.budgetUnits * 0.6);
    await h.prisma.player.updateMany({ where: { leagueId: league.id }, data: { priceUnits: price } });

    const r = await race(players.map((p) => () => h.transfers.execute(league.id, owner.id, { idempotencyKey: h.key(), playerInId: p.id })));

    expect(fulfilled(r)).toHaveLength(1);
    expect(rejectedCodes(r)).toEqual(['INSUFFICIENT_BUDGET']);
    const after = await h.prisma.fantasyTeam.findUniqueOrThrow({ where: { id: t.id } });
    expect(after.budgetUnits).toBe(t.budgetUnits - price);
    expect(await h.prisma.transfer.count({ where: { teamId: t.id } })).toBe(1);
    expect(await h.prisma.fantasySquadSlot.count({ where: { teamId: t.id } })).toBe(1);
  });

  it('the same idempotency key sent twice at once is applied once; the other call is a replay', async () => {
    const { league, owner, players } = await h.league({ players: 1 });
    await h.openGameweek(league.id, owner.id);
    const t = await h.team(league.id, owner.id);
    const dto = { idempotencyKey: h.key(), playerInId: players[0]!.id };

    const r = await race([() => h.transfers.execute(league.id, owner.id, dto), () => h.transfers.execute(league.id, owner.id, dto)]);

    const ok = fulfilled(r);
    expect(ok).toHaveLength(2);
    expect(ok.filter((x) => x.replayed)).toHaveLength(1);
    expect(ok[0]?.transfer.id).toBe(ok[1]?.transfer.id);
    expect(await h.prisma.transfer.count({ where: { teamId: t.id } })).toBe(1);
    const after = await h.prisma.fantasyTeam.findUniqueOrThrow({ where: { id: t.id } });
    expect(after.budgetUnits).toBe(t.budgetUnits - 1000);
  });

  it('transfer vs gameweek lock: the transfer is either inside the frozen snapshot or rejected, never half-way', async () => {
    for (let i = 0; i < 5; i++) {
      const { league, owner, players } = await h.league({ players: 1 });
      const gw = await h.openGameweek(league.id, owner.id);
      const t = await h.team(league.id, owner.id);

      const [buy, lock] = (await race<unknown>([
        () => h.transfers.execute(league.id, owner.id, { idempotencyKey: h.key(), playerInId: players[0]!.id }),
        () => h.gameweeks.lock(league.id, owner.id, gw.id),
      ])) as [PromiseSettledResult<unknown>, PromiseSettledResult<unknown>];

      expect(lock.status).toBe('fulfilled');
      const snap = await h.prisma.gameweekSquadSnapshot.count({ where: { teamId: t.id, gameweekId: gw.id, playerId: players[0]!.id } });
      const slot = await h.prisma.fantasySquadSlot.count({ where: { teamId: t.id, playerId: players[0]!.id } });
      if (buy.status === 'fulfilled') {
        expect(snap).toBe(1);
        expect(slot).toBe(1);
      } else {
        expect(['MARKET_LOCKED', 'NO_OPEN_GAMEWEEK']).toContain(((buy as PromiseRejectedResult).reason as DomainError).code);
        expect(snap).toBe(0);
        expect(slot).toBe(0);
      }
    }
  });
});

describe('league roles', () => {
  it('four simultaneous promotions to ADMIN: the owner+admin cap of 3 holds', async () => {
    const { league, owner, members } = await h.league({ members: 4 });
    const r = await race(members.map((m) => () => h.leagues.setRole(league.id, { id: owner.id, role: 'OWNER' }, m.id, 'ADMIN')));

    expect(fulfilled(r)).toHaveLength(2);
    for (const x of r) if (x.status === 'rejected') expect(x.reason).toBeInstanceOf(DomainError);
    const privileged = await h.prisma.leagueMembership.count({ where: { leagueId: league.id, leftAt: null, role: { in: ['OWNER', 'ADMIN'] } } });
    expect(privileged).toBe(3);
  });

  it('ownership transfer while a promotion is racing keeps exactly one owner', async () => {
    const { league, owner, members } = await h.league({ members: 2 });
    await race<unknown>([
      () => h.leagues.transferOwnership(league.id, owner.id, members[0]!.id),
      () => h.leagues.setRole(league.id, { id: owner.id, role: 'OWNER' }, members[1]!.id, 'ADMIN'),
    ]);
    expect(await h.prisma.leagueMembership.count({ where: { leagueId: league.id, leftAt: null, role: 'OWNER' } })).toBe(1);
    expect(await h.prisma.leagueMembership.count({ where: { leagueId: league.id, leftAt: null, role: { in: ['OWNER', 'ADMIN'] } } })).toBeLessThanOrEqual(3);
  });
});

describe('auth', () => {
  it('the same refresh token used twice at once: exactly one rotation wins and its new token keeps working', async () => {
    const email = `refresh-${Date.now()}@test.local`;
    const reg = await h.auth.register({ email, password: 'a-long-test-password-123', displayName: 'Racer' }, {});
    const r = await race([() => h.auth.refresh(reg.refreshToken, {}), () => h.auth.refresh(reg.refreshToken, {})]);

    const won = fulfilled(r);
    expect(won).toHaveLength(1);
    expect(rejectedCodes(r)).toEqual(['REFRESH_REUSED']);
    await expect(h.auth.refresh((won[0] as { refreshToken: string }).refreshToken, {})).resolves.toBeDefined();
  });
});

describe('match scoring', () => {
  it('two simultaneous score calls on one match produce one calculation; the other replays', async () => {
    const { league, owner, players } = await h.league({ players: 10 });
    const gw = await h.openGameweek(league.id, owner.id);
    await h.gameweeks.lock(league.id, owner.id, gw.id);
    const m = await h.matches.create(league.id, owner.id, { gameweekId: gw.id, scheduledAt: h.days(2) });
    const ids = players.map((p) => p.id);
    await h.matches.setLineup(league.id, owner.id, m.id, { sideA: { starters: ids.slice(0, 5) }, sideB: { starters: ids.slice(5, 10) } });
    await h.matches.finalizeLineup(league.id, owner.id, m.id);
    await h.matches.start(league.id, owner.id, m.id);
    await h.matches.complete(league.id, owner.id, m.id, { scoreA: 3, scoreB: 1 });
    const line = { minutesPlayed: 40, started: true, goals: 1, assists: 0, cleanSheet: false, saves: 0, penaltiesSaved: 0, goalsConceded: 1, defensiveContributions: 0, yellowCards: 0, redCards: 0, ownGoals: 0 };
    for (const id of ids) {
      const sub = await h.stats.submit(league.id, owner.id, m.id, id, line);
      await h.stats.confirm(league.id, owner.id, m.id, sub.submissionId);
    }

    const r = await race([() => h.scoring.scoreMatch(league.id, owner.id, m.id), () => h.scoring.scoreMatch(league.id, owner.id, m.id)]);

    const ok = fulfilled(r) as Array<{ replayed: boolean }>;
    expect(ok).toHaveLength(2);
    expect(ok.filter((x) => !x.replayed)).toHaveLength(1);
    const current = await h.prisma.playerPoints.findMany({ where: { matchId: m.id, isCurrent: true } });
    expect(current).toHaveLength(10);
    expect(Math.max(...current.map((p: { calculationVersion: number }) => p.calculationVersion))).toBe(1);
    expect(await h.prisma.playerPoints.count({ where: { matchId: m.id } })).toBe(10);
  });
});

// Still to write (listed in SETUP.md section 9). Each needs its own fixture; do them next.
describe.skip('TODO integration coverage', () => {
  it.todo('two admins approving the same player application');
  it.todo('card activation racing a gameweek lock');
  it.todo('Free Hit restore returns the previous squad and budget exactly');
  it.todo('publishing a market update while an admin edits a price (STALE_PREVIEW)');
  it.todo('confirming a stat correction while the match is being scored');
  it.todo('two concurrent finalizes: one result, one set of notifications');
  it.todo('two admins setting the same weekly award');
});

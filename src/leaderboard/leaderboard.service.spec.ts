import { LeaderboardService } from './leaderboard.service';

function world(opts: { gwStatus?: string; playerInLeague?: boolean; existingAward?: any } = {}) {
  const gws = [
    { id: 'g1', number: 1, status: 'FINALIZED' },
    { id: 'g2', number: 2, status: 'FINALIZED' },
    { id: 'g3', number: 3, status: 'SCORING' },
  ];
  const points = [
    { teamId: 'a', gameweekId: 'g1', totalCentipoints: 300 },
    { teamId: 'b', gameweekId: 'g1', totalCentipoints: 100 },
    { teamId: 'a', gameweekId: 'g2', totalCentipoints: 0 },
    { teamId: 'b', gameweekId: 'g2', totalCentipoints: 500 },
    { teamId: 'a', gameweekId: 'g3', totalCentipoints: 9999 }, // unpublished: must never show
  ];
  const audits: any[] = [];
  const notes: any[] = [];
  let award = opts.existingAward ?? null;
  const tx: any = {
    fantasyTeam: { findMany: async () => [{ id: 'a', name: 'Team A' }, { id: 'b', name: 'Team B' }] },
    gameweek: {
      findMany: async ({ where }: any) => gws.filter((g) => g.status === where.status && (!where.number || g.number <= where.number.lte)),
      findFirst: async ({ where }: any) => (where.id === 'g1' ? { ...gws[0], status: opts.gwStatus ?? 'FINALIZED' } : null),
    },
    teamGameweekPoints: { findMany: async ({ where }: any) => points.filter((p) => where.gameweekId.in.includes(p.gameweekId)) },
    player: { findFirst: async () => (opts.playerInLeague === false ? null : { id: 'p1', name: 'Karim' }) },
    weeklyAward: {
      findUnique: async () => award,
      upsert: async ({ create, update }: any) => (award = { id: 'aw1', ...(award ?? create), ...(award ? update : {}) }),
    },
  };
  const prisma: any = { ...tx, $transaction: async (fn: any) => fn(tx) };
  const svc = new LeaderboardService(prisma, { record: async (_t: any, e: any) => void audits.push(e) } as any, { notifyLeagueMembers: async (...a: any[]) => void notes.push(a) } as any);
  return { svc, audits, notes };
}

describe('LeaderboardService.standings', () => {
  it('uses finalized gameweeks only and reports movement against the previous gameweek', async () => {
    const r = await world().svc.standings('L');
    expect(r.afterGameweek).toBe(2);
    expect(r.standings.map((s) => [s.teamId, s.rank, s.totalCentipoints, s.movement])).toEqual([
      ['b', 1, 600, 1],
      ['a', 2, 300, -1],
    ]);
  });
  it('upToGameweek gives the historical table with no movement for the first gameweek', async () => {
    const r = await world().svc.standings('L', 1);
    expect(r.afterGameweek).toBe(1);
    expect(r.standings.map((s) => [s.teamId, s.movement])).toEqual([['a', null], ['b', null]]);
  });
});

describe('LeaderboardService.setAward', () => {
  const dto = { playerId: 'p1', reason: 'Hat-trick' };
  it('only after the gameweek is finalized', async () => {
    await expect(world({ gwStatus: 'SCORING' }).svc.setAward('L', 'U', 'g1', dto)).rejects.toMatchObject({ code: 'RESULTS_NOT_PUBLISHED' });
  });
  it('rejects a player from another league', async () => {
    await expect(world({ playerInLeague: false }).svc.setAward('L', 'U', 'g1', dto)).rejects.toMatchObject({ code: 'PLAYER_NOT_FOUND' });
  });
  it('creates, audits and notifies members', async () => {
    const { svc, audits, notes } = world();
    const r = await svc.setAward('L', 'U', 'g1', dto);
    expect(r).toMatchObject({ playerName: 'Karim', replaced: false });
    expect(audits[0].action).toBe('award.set');
    expect(notes[0][2]).toBe('WEEKLY_AWARD');
    expect(notes[0][3]).toBe('gw:g1:player:p1');
  });
  it('replacing the winner is audited with before/after', async () => {
    const { svc, audits } = world({ existingAward: { id: 'aw1', playerId: 'p0', reason: 'old' } });
    const r = await svc.setAward('L', 'U', 'g1', dto);
    expect(r.replaced).toBe(true);
    expect(audits[0]).toMatchObject({ action: 'award.replaced', before: { playerId: 'p0', reason: 'old' } });
  });
});

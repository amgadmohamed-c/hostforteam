import { DEFAULT_RULE_CONFIG } from '../domain/rules/defaults';
import { ScoringService } from './scoring.service';

const R = DEFAULT_RULE_CONFIG;
const stat = (o: any = {}) => ({
  id: 's' + Math.random(), revision: 1, status: 'CONFIRMED', minutesPlayed: 40, started: true, goals: 0, assists: 0, cleanSheet: false,
  saves: 0, penaltiesSaved: 0, goalsConceded: 0, defensiveContributions: 0, yellowCards: 0, redCards: 0, ownGoals: 0, ...o,
});

function matchWorld(opts: { status?: string; gwStatus?: string; lineup?: any[]; stats?: Record<string, any> } = {}) {
  const state: any = {
    match: { id: 'M', gameweekId: 'G', status: opts.status ?? 'COMPLETED' },
    points: [] as any[],
  };
  const lineup = opts.lineup ?? [
    { playerId: 'a', player: { primaryPosition: 'ST' } },
    { playerId: 'b', player: { primaryPosition: 'MID' } },
  ];
  const stats = opts.stats ?? { a: stat({ goals: 2 }), b: stat() };
  const tx: any = {
    $queryRaw: async () => [{ id: 'M' }],
    match: { findUniqueOrThrow: async () => state.match, update: async ({ data }: any) => void Object.assign(state.match, data) },
    gameweek: { findUniqueOrThrow: async () => ({ id: 'G', status: opts.gwStatus ?? 'LOCKED', ruleVersionId: 'RV', ruleVersion: { resolved: R } }) },
    matchLineup: { findMany: async () => lineup },
    matchStatistic: { findMany: async () => Object.entries(stats).map(([playerId, s]) => ({ playerId, ...s })) },
    playerPoints: {
      findFirst: async () => state.points.length ? { calculationVersion: Math.max(...state.points.map((p: any) => p.calculationVersion)) } : null,
      updateMany: async () => void state.points.forEach((p: any) => (p.isCurrent = false)),
      createMany: async ({ data }: any) => void state.points.push(...data),
    },
  };
  const audits: any[] = [];
  const svc = new ScoringService({ ...tx, $transaction: async (fn: any) => fn(tx) } as any, { record: async (_t: any, e: any) => void audits.push(e) } as any, noNotify);
  return { svc, state, audits };
}

const noNotify: any = { notifyLeagueMembers: async () => 0 };

describe('ScoringService.scoreMatch', () => {
  it('scores every lineup player from confirmed stats at their primary position and marks the match SCORED', async () => {
    const { svc, state } = matchWorld();
    const r = await svc.scoreMatch('L', 'U', 'M');
    expect(r).toMatchObject({ replayed: false, calculationVersion: 1, players: 2 });
    const a = state.points.find((p: any) => p.playerId === 'a');
    expect(a.baseCentipoints).toBe(R.scoring.appearance + 2 * R.scoring.goal.ST);
    expect(a.isCurrent).toBe(true);
    expect(state.match.status).toBe('SCORED');
  });

  it('is idempotent: scoring a SCORED match again writes nothing', async () => {
    const { svc, state } = matchWorld({ status: 'SCORED' });
    expect(await svc.scoreMatch('L', 'U', 'M')).toEqual({ matchId: 'M', replayed: true });
    expect(state.points).toHaveLength(0);
  });

  it('a correction + rescore creates version 2 and retires version 1 without deleting it', async () => {
    const { svc, state } = matchWorld();
    await svc.scoreMatch('L', 'U', 'M');
    state.match.status = 'COMPLETED'; // what stats.confirm does on a SCORED match
    const r = await svc.scoreMatch('L', 'U', 'M');
    expect(r).toMatchObject({ calculationVersion: 2 });
    expect(state.points).toHaveLength(4);
    expect(state.points.filter((p: any) => p.isCurrent && p.calculationVersion === 2)).toHaveLength(2);
    expect(state.points.filter((p: any) => p.calculationVersion === 1).every((p: any) => !p.isCurrent)).toBe(true);
  });

  it('refuses when a lineup player has no confirmed stat line, listing who', async () => {
    const { svc, state } = matchWorld({ stats: { a: stat() } });
    await expect(svc.scoreMatch('L', 'U', 'M')).rejects.toMatchObject({ code: 'STATS_MISSING', details: { missingPlayerIds: ['b'] } });
    expect(state.points).toHaveLength(0);
    expect(state.match.status).toBe('COMPLETED');
  });

  it('only COMPLETED matches can be scored, and finalized gameweeks are frozen', async () => {
    await expect(matchWorld({ status: 'IN_PROGRESS' }).svc.scoreMatch('L', 'U', 'M')).rejects.toMatchObject({ code: 'INVALID_MATCH_STATE' });
    await expect(matchWorld({ gwStatus: 'FINALIZED' }).svc.scoreMatch('L', 'U', 'M')).rejects.toMatchObject({ code: 'GAMEWEEK_FINALIZED' });
  });
});

function gwWorld(opts: { gwStatus?: string; matches?: any[]; captain?: any[]; penalties?: any[]; cards?: { teamId: string; type: string }[] } = {}) {
  const state: any = { teamPoints: [] as any[], gw: { id: 'G', number: 2, status: opts.gwStatus ?? 'LOCKED', ruleVersionId: 'RV', ruleVersion: { resolved: R } } };
  const snaps = [
    { teamId: 'T1', playerId: 'p1', slot: 'STARTER' },
    { teamId: 'T1', playerId: 'p2', slot: 'STARTER' },
    { teamId: 'T1', playerId: 'p3', slot: 'SUBSTITUTE' },
    { teamId: 'T2', playerId: 'p1', slot: 'STARTER' },
  ];
  const tx: any = {
    $queryRaw: async () => [{ id: 'G' }],
    gameweek: { findUniqueOrThrow: async () => state.gw, update: async ({ data }: any) => void Object.assign(state.gw, data) },
    match: { findMany: async () => opts.matches ?? [{ id: 'M', status: 'SCORED' }] },
    playerPoints: { findMany: async () => [{ playerId: 'p1', baseCentipoints: 1000 }, { playerId: 'p1', baseCentipoints: 200 }, { playerId: 'p2', baseCentipoints: 500 }, { playerId: 'p3', baseCentipoints: 700 }] },
    gameweekSquadSnapshot: { findMany: async () => snaps },
    fantasyTeam: { findMany: async () => [{ id: 'T1', ownerId: 'u1' }, { id: 'T2', ownerId: 'u2' }] },
    player: { findMany: async () => [{ id: 'p1', linkedUserId: null }, { id: 'p2', linkedUserId: 'u1' }, { id: 'p3', linkedUserId: null }] },
    captainSelection: { findMany: async () => opts.captain ?? [] },
    fantasyCardUsage: { findMany: async () => (opts.cards ?? []).map((c) => ({ teamId: c.teamId, inventory: { definition: { type: c.type } } })) },
    transfer: { groupBy: async () => opts.penalties ?? [] },
    teamGameweekPoints: {
      findFirst: async () => state.teamPoints.length ? { calculationVersion: Math.max(...state.teamPoints.map((p: any) => p.calculationVersion)) } : null,
      updateMany: async () => void state.teamPoints.forEach((p: any) => (p.isCurrent = false)),
      createMany: async ({ data }: any) => void state.teamPoints.push(...data),
    },
  };
  const svc = new ScoringService({ ...tx, $transaction: async (fn: any) => fn(tx) } as any, { record: async () => undefined } as any, noNotify);
  return { svc, state };
}

describe('ScoringService.scoreGameweek', () => {
  it('sums a player across matches, ignores the bench, applies the captain, subtracts transfer penalties', async () => {
    const { svc, state } = gwWorld({
      captain: [{ teamId: 'T1', playerId: 'p1', gameweek: { number: 2 } }],
      penalties: [{ teamId: 'T1', _sum: { penaltyPoints: 4 } }],
    });
    const r = await svc.scoreGameweek('L', 'U', 'G');
    expect(r).toEqual({ gameweekId: 'G', calculationVersion: 1, teams: 2 });
    const t1 = state.teamPoints.find((p: any) => p.teamId === 'T1');
    // p1 = 1200 x2 (captain) + p2 = 500 (bench p3 not counted) - 4pts penalty (400)
    expect(t1.playersCentipoints).toBe(2400 + 500);
    expect(t1.totalCentipoints).toBe(2400 + 500 - 400);
    expect(state.teamPoints.find((p: any) => p.teamId === 'T2').totalCentipoints).toBe(1200);
    expect(state.gw.status).toBe('SCORING');
  });

  it('a captain who is the manager\'s own linked player gets the self-captain penalty multiplier, not the bonus', async () => {
    const { svc, state } = gwWorld({ captain: [{ teamId: 'T1', playerId: 'p2', gameweek: { number: 2 } }] });
    await svc.scoreGameweek('L', 'U', 'G');
    const t1 = state.teamPoints.find((p: any) => p.teamId === 'T1');
    const expected = 1200 + Math.round((500 * R.captain.selfCaptainMultiplierBp) / 10_000);
    expect(t1.playersCentipoints).toBe(expected);
  });

  it('carries the previous gameweek\'s captain forward when none was chosen this week', async () => {
    const { svc, state } = gwWorld({ captain: [{ teamId: 'T1', playerId: 'p1', gameweek: { number: 1 } }] });
    await svc.scoreGameweek('L', 'U', 'G');
    expect(state.teamPoints.find((p: any) => p.teamId === 'T1').breakdown.captainPlayerId).toBe('p1');
  });

  it('re-running creates version 2 and retires version 1', async () => {
    const { svc, state } = gwWorld();
    await svc.scoreGameweek('L', 'U', 'G');
    const r = await svc.scoreGameweek('L', 'U', 'G');
    expect(r.calculationVersion).toBe(2);
    expect(state.teamPoints.filter((p: any) => p.isCurrent)).toHaveLength(2);
    expect(state.teamPoints).toHaveLength(4);
  });

  it('refuses unless the gameweek is locked and every non-cancelled match is scored', async () => {
    await expect(gwWorld({ gwStatus: 'OPEN' }).svc.scoreGameweek('L', 'U', 'G')).rejects.toMatchObject({ code: 'INVALID_GAMEWEEK_STATE' });
    await expect(gwWorld({ gwStatus: 'FINALIZED' }).svc.scoreGameweek('L', 'U', 'G')).rejects.toMatchObject({ code: 'INVALID_GAMEWEEK_STATE' });
    await expect(gwWorld({ matches: [{ id: 'M', status: 'COMPLETED' }] }).svc.scoreGameweek('L', 'U', 'G')).rejects.toMatchObject({ code: 'MATCHES_NOT_SCORED' });
    await expect(gwWorld({ matches: [] }).svc.scoreGameweek('L', 'U', 'G')).rejects.toMatchObject({ code: 'NO_MATCHES' });
  });
});

describe('ScoringService.scoreGameweek with cards', () => {
  it('Bench Boost counts the substitute', async () => {
    const { svc, state } = gwWorld({ cards: [{ teamId: 'T1', type: 'BENCH_BOOST' }] });
    await svc.scoreGameweek('L', 'U', 'G');
    const t1 = state.teamPoints.find((p: any) => p.teamId === 'T1');
    expect(t1.playersCentipoints).toBe(1200 + 500 + 700);
    expect(t1.breakdown.activeCards).toEqual(['BENCH_BOOST']);
    expect(state.teamPoints.find((p: any) => p.teamId === 'T2').playersCentipoints).toBe(1200); // other team unaffected
  });
  it('Triple Captain multiplies the captain by the triple multiplier instead of the normal one', async () => {
    const { svc, state } = gwWorld({ captain: [{ teamId: 'T1', playerId: 'p1', gameweek: { number: 2 } }], cards: [{ teamId: 'T1', type: 'TRIPLE_CAPTAIN' }] });
    await svc.scoreGameweek('L', 'U', 'G');
    const t1 = state.teamPoints.find((p: any) => p.teamId === 'T1');
    expect(t1.playersCentipoints).toBe(Math.round((1200 * R.captain.tripleCaptainMultiplierBp) / 10_000) + 500);
  });
  it('Triple Captain with no usable captain is dropped and recorded, not a crash', async () => {
    const { svc, state } = gwWorld({ cards: [{ teamId: 'T1', type: 'TRIPLE_CAPTAIN' }] });
    await expect(svc.scoreGameweek('L', 'U', 'G')).resolves.toMatchObject({ teams: 2 });
    const t1 = state.teamPoints.find((p: any) => p.teamId === 'T1');
    expect(t1.breakdown).toMatchObject({ activeCards: [], droppedCards: ['TRIPLE_CAPTAIN'] });
    expect(t1.playersCentipoints).toBe(1700);
  });
});

describe('ScoringService.finalizeGameweek notifications', () => {
  it('publishes results and notifies league members in the same transaction', async () => {
    const calls: any[] = [];
    const gw: any = { id: 'G', status: 'SCORING', number: 4 };
    const tx: any = {
      $queryRaw: async () => [{ id: 'G' }],
      gameweek: { findUniqueOrThrow: async () => gw, update: async ({ data }: any) => void Object.assign(gw, data) },
      match: { count: async () => 0 },
      playerPoints: { findFirst: async () => ({ createdAt: new Date(1) }) },
      teamGameweekPoints: { findFirst: async () => ({ createdAt: new Date(2) }) },
    };
    const svc = new ScoringService({ ...tx, $transaction: async (fn: any) => fn(tx) } as any, { record: async () => undefined } as any, { notifyLeagueMembers: async (...a: any[]) => void calls.push(a) } as any);
    const r = await svc.finalizeGameweek('L', 'U', 'G');
    expect(r.status).toBe('FINALIZED');
    expect(calls).toHaveLength(1);
    expect(calls[0].slice(1, 4)).toEqual(['L', 'GAMEWEEK_RESULTS_PUBLISHED', 'gw:G']);
    expect(calls[0][4]).toMatchObject({ gameweekNumber: 4 });
  });
});

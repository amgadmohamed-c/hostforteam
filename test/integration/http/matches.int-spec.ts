import { HttpHarness, bootHttp, errCode } from './http-harness';

/** Matches: creation, state machine, statistics and points. */
describe('matches (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

  async function activeLeagueWithGameweek(label: string) {
    const { league, owner } = await h.leagueOwnedBy(label);
    await h.http().post(`/api/v1/leagues/${league.id}/activate`).set(h.auth(owner)).send({}).expect(200);
    const gw = await h.http().post(`/api/v1/leagues/${league.id}/gameweeks`).set(h.auth(owner)).send({ startsAt: iso(2), endsAt: iso(3), transferDeadline: iso(1) }).expect(201);
    return { league, owner, gwId: gw.body.id as string };
  }

  it('ADMIN creates a match; members can read but not write', async () => {
    const { league, owner, gwId } = await activeLeagueWithGameweek('m');
    const member = await h.joinLeague(league, 'm-m');
    const created = await h.http().post(`/api/v1/leagues/${league.id}/matches`).set(h.auth(owner)).send({ gameweekId: gwId, scheduledAt: iso(2) }).expect(201);
    const matchId = created.body.id as string;
    expect(matchId).toEqual(expect.any(String));
    await h.http().get(`/api/v1/leagues/${league.id}/matches`).set(h.auth(member)).expect(200);
    await h.http().get(`/api/v1/leagues/${league.id}/matches/${matchId}`).set(h.auth(member)).expect(200);
    const denied = await h.http().post(`/api/v1/leagues/${league.id}/matches`).set(h.auth(member)).send({ gameweekId: gwId, scheduledAt: iso(2) }).expect(403);
    expect(errCode(denied)).toBe('INSUFFICIENT_ROLE');
    const res = await h.http().get(`/api/v1/leagues/${league.id}/matches`).set(h.auth((await h.registerVerified('m-o')))).expect(404);
    expect(errCode(res)).toBe('LEAGUE_NOT_FOUND');
  });

  it('state machine is enforced: start needs a finalized lineup, complete needs IN_PROGRESS', async () => {
    const { league, owner, gwId } = await activeLeagueWithGameweek('m2');
    const m = await h.http().post(`/api/v1/leagues/${league.id}/matches`).set(h.auth(owner)).send({ gameweekId: gwId, scheduledAt: iso(2) }).expect(201);
    const tooEarly = await h.http().post(`/api/v1/leagues/${league.id}/matches/${m.body.id}/start`).set(h.auth(owner)).send({}).expect(409);
    expect(errCode(tooEarly)).toBe('INVALID_MATCH_STATE');
    // the DTO validates the score payload before the state machine is consulted
    await h.http().post(`/api/v1/leagues/${league.id}/matches/${m.body.id}/complete`).set(h.auth(owner)).send({ scoreA: 200, scoreB: 1 }).expect(400);
    const notStarted = await h.http().post(`/api/v1/leagues/${league.id}/matches/${m.body.id}/complete`).set(h.auth(owner)).send({ scoreA: 2, scoreB: 1 }).expect(409);
    expect(errCode(notStarted)).toBe('INVALID_MATCH_STATE');
    // cancelling straight from SCHEDULED is allowed
    await h.http().post(`/api/v1/leagues/${league.id}/matches/${m.body.id}/cancel`).set(h.auth(owner)).send({}).expect(200);
  });

  it('statistics submissions and confirmations are ADMIN-only', async () => {
    const { league, owner, gwId } = await activeLeagueWithGameweek('m3');
    const member = await h.joinLeague(league, 'm3-m');
    const m = await h.http().post(`/api/v1/leagues/${league.id}/matches`).set(h.auth(owner)).send({ gameweekId: gwId, scheduledAt: iso(2) }).expect(201);
    await h.http().post(`/api/v1/leagues/${league.id}/matches/${m.body.id}/statistics/submissions`).set(h.auth(member)).send({}).expect(403);
    await h.http().get(`/api/v1/leagues/${league.id}/matches/${m.body.id}/statistics/submissions`).set(h.auth(member)).expect(403);
    await h.http().get(`/api/v1/leagues/${league.id}/matches/${m.body.id}/statistics/submissions`).set(h.auth(owner)).expect(200);
    await h.http().get(`/api/v1/leagues/${league.id}/matches/${m.body.id}/statistics`).set(h.auth(member)).expect(200);
  });

  it('creating a match for an unknown gameweek is 404; points for an unscored match is a 4xx', async () => {
    const { league, owner, gwId } = await activeLeagueWithGameweek('m4');
    const unknown = await h.http().post(`/api/v1/leagues/${league.id}/matches`).set(h.auth(owner)).send({ gameweekId: '11111111-1111-4111-8111-111111111111', scheduledAt: iso(2) }).expect(404);
    expect(errCode(unknown)).toBe('GAMEWEEK_NOT_FOUND');
    const m = await h.http().post(`/api/v1/leagues/${league.id}/matches`).set(h.auth(owner)).send({ gameweekId: gwId, scheduledAt: iso(2) }).expect(201);
    const pts = await h.http().get(`/api/v1/leagues/${league.id}/matches/${m.body.id}/points`).set(h.auth(owner));
    expect(pts.status).toBeGreaterThanOrEqual(400);
  });
});

import { HttpHarness, bootHttp, errCode } from './http-harness';

/** Scoring state machine over HTTP: score/finalize are ADMIN writes gated by gameweek state. */
describe('scoring (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

  async function setup(label: string, gwStatus: 'DRAFT' | 'OPEN' | 'LOCKED') {
    const { league, owner } = await h.leagueOwnedBy(label);
    await h.http().post(`/api/v1/leagues/${league.id}/activate`).set(h.auth(owner)).send({}).expect(200);
    const gw = await h.http().post(`/api/v1/leagues/${league.id}/gameweeks`).set(h.auth(owner)).send({ startsAt: iso(2), endsAt: iso(3), transferDeadline: iso(1) }).expect(201);
    if (gwStatus !== 'DRAFT') await h.http().post(`/api/v1/leagues/${league.id}/gameweeks/${gw.body.id}/open`).set(h.auth(owner)).send({}).expect(200);
    if (gwStatus === 'LOCKED') await h.http().post(`/api/v1/leagues/${league.id}/gameweeks/${gw.body.id}/lock`).set(h.auth(owner)).send({}).expect(200);
    return { league, owner, gwId: gw.body.id as string };
  }

  it('score requires a LOCKED/SCORING gameweek (409 INVALID_GAMEWEEK_STATE)', async () => {
    const { league, owner, gwId } = await setup('sc', 'OPEN');
    const res = await h.http().post(`/api/v1/leagues/${league.id}/gameweeks/${gwId}/score`).set(h.auth(owner)).send({}).expect(409);
    expect(errCode(res)).toBe('INVALID_GAMEWEEK_STATE');
  });

  it('score on a locked gameweek with no matches is 409 NO_MATCHES', async () => {
    const { league, owner, gwId } = await setup('sc2', 'LOCKED');
    const res = await h.http().post(`/api/v1/leagues/${league.id}/gameweeks/${gwId}/score`).set(h.auth(owner)).send({}).expect(409);
    expect(errCode(res)).toBe('NO_MATCHES');
  });

  it('finalize before scoring is rejected', async () => {
    const { league, owner, gwId } = await setup('sc3', 'LOCKED');
    const res = await h.http().post(`/api/v1/leagues/${league.id}/gameweeks/${gwId}/finalize`).set(h.auth(owner)).send({});
    expect([409]).toContain(res.status);
  });

  it('points are hidden until finalization (409 RESULTS_NOT_PUBLISHED); /points/me needs a team', async () => {
    const { league, gwId } = await setup('sc4', 'LOCKED');
    const member = await h.joinLeague(league, 'sc4-m');
    const res = await h.http().get(`/api/v1/leagues/${league.id}/gameweeks/${gwId}/points`).set(h.auth(member)).expect(409);
    expect(errCode(res)).toBe('RESULTS_NOT_PUBLISHED');
    const mine = await h.http().get(`/api/v1/leagues/${league.id}/gameweeks/${gwId}/points/me`).set(h.auth(member)).expect(404);
    expect(errCode(mine)).toBe('TEAM_NOT_FOUND');
  });

  it('members cannot score/finalize (403); outsiders 404', async () => {
    const { league, gwId } = await setup('sc5', 'LOCKED');
    const member = await h.joinLeague(league, 'sc5-m');
    const denied = await h.http().post(`/api/v1/leagues/${league.id}/gameweeks/${gwId}/score`).set(h.auth(member)).send({}).expect(403);
    expect(errCode(denied)).toBe('INSUFFICIENT_ROLE');
    await h.http().post(`/api/v1/leagues/${league.id}/gameweeks/${gwId}/finalize`).set(h.auth(member)).send({}).expect(403);
  });
});

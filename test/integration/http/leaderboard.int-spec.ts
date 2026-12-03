import { HttpHarness, bootHttp, errCode } from './http-harness';

/** Leaderboard + awards over HTTP. */
describe('leaderboard (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  it('members can read the leaderboard and awards; outsiders get 404', async () => {
    const { league, owner } = await h.leagueOwnedBy('lb');
    const member = await h.joinLeague(league, 'lb-m');
    const outsider = await h.registerVerified('lb-o');
    const lb = await h.http().get(`/api/v1/leagues/${league.id}/leaderboard`).set(h.auth(member)).expect(200);
    expect(lb.body).toHaveProperty('standings');
    await h.http().get(`/api/v1/leagues/${league.id}/awards`).set(h.auth(member)).expect(200);
    const res = await h.http().get(`/api/v1/leagues/${league.id}/leaderboard`).set(h.auth(outsider)).expect(404);
    expect(errCode(res)).toBe('LEAGUE_NOT_FOUND');
  });

  it('PUT award requires ADMIN and a gameweek in this league', async () => {
    const { league, owner } = await h.leagueOwnedBy('lb2');
    await h.http().post(`/api/v1/leagues/${league.id}/activate`).set(h.auth(owner)).send({}).expect(200);
    const member = await h.joinLeague(league, 'lb2-m');
    const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    const gw = await h.http().post(`/api/v1/leagues/${league.id}/gameweeks`).set(h.auth(owner)).send({ startsAt: iso(2), endsAt: iso(3), transferDeadline: iso(1) }).expect(201);
    // not finalized yet -> 409 RESULTS_NOT_PUBLISHED
    const p = await h.http().post(`/api/v1/leagues/${league.id}/players`).set(h.auth(owner)).send({ name: 'Awarded Star', primaryPosition: 'ST', ratingCenti: 800, priceUnits: 900 }).expect(201);
    const denied = await h.http().put(`/api/v1/leagues/${league.id}/gameweeks/${gw.body.id}/award`).set(h.auth(member)).send({ playerId: p.body.id, reason: 'Best on ground' }).expect(403);
    expect(errCode(denied)).toBe('INSUFFICIENT_ROLE');
    const conflict = await h.http().put(`/api/v1/leagues/${league.id}/gameweeks/${gw.body.id}/award`).set(h.auth(owner)).send({ playerId: p.body.id, reason: 'Best on ground' }).expect(409);
    expect(errCode(conflict)).toBe('RESULTS_NOT_PUBLISHED');
  });

  it('upToGameweek query is accepted', async () => {
    const { league } = await h.leagueOwnedBy('lb3');
    const member = await h.joinLeague(league, 'lb3-m');
    await h.http().get(`/api/v1/leagues/${league.id}/leaderboard?upToGameweek=1`).set(h.auth(member)).expect(200);
    await h.http().get(`/api/v1/leagues/${league.id}/leaderboard?upToGameweek=0`).set(h.auth(member)).expect(400);
  });
});

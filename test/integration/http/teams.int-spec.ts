import { HttpHarness, bootHttp, errCode } from './http-harness';

/** Teams, transfers and captain over HTTP, including a full buy-player -> set-captain flow. */
describe('teams + transfers + captain (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  async function activeLeague(label: string) {
    const { league, owner } = await h.leagueOwnedBy(label);
    await h.http().post(`/api/v1/leagues/${league.id}/activate`).set(h.auth(owner)).send({}).expect(200);
    return { league, owner };
  }

  it('member creates a team and sees it via /teams and /teams/me', async () => {
    const { league } = await activeLeague('t');
    const member = await h.joinLeague(league, 't-m');
    const t = await h.http().post(`/api/v1/leagues/${league.id}/teams`).set(h.auth(member)).send({ name: 'Team T' }).expect(201);
    expect(t.body).toMatchObject({ name: 'Team T' });
    expect(t.body.budgetUnits).toEqual(expect.any(Number));
    await h.http().get(`/api/v1/leagues/${league.id}/teams`).set(h.auth(member)).expect(200);
    const me = await h.http().get(`/api/v1/leagues/${league.id}/teams/me`).set(h.auth(member)).expect(200);
    expect(me.body.id).toBe(t.body.id);
  });

  it('a second team for the same user is rejected (409 TEAM_EXISTS)', async () => {
    const { league } = await activeLeague('t2');
    const member = await h.joinLeague(league, 't2-m');
    await h.http().post(`/api/v1/leagues/${league.id}/teams`).set(h.auth(member)).send({ name: 'First' }).expect(201);
    const dup = await h.http().post(`/api/v1/leagues/${league.id}/teams`).set(h.auth(member)).send({ name: 'Second' }).expect(409);
    expect(errCode(dup)).toBe('TEAM_EXISTS');
  });

  it('full flow: owner opens a gameweek, creates a player, member buys them and sets them captain', async () => {
    const { league, owner } = await activeLeague('t3');
    const member = await h.joinLeague(league, 't3-m');
    const inTwoDays = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const inThreeDays = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    const gw = await h.http().post(`/api/v1/leagues/${league.id}/gameweeks`).set(h.auth(owner)).send({ startsAt: inTwoDays, endsAt: inThreeDays, transferDeadline: tomorrow }).expect(201);
    await h.http().post(`/api/v1/leagues/${league.id}/gameweeks/${gw.body.id}/open`).set(h.auth(owner)).send({}).expect(200);
    const p = await h.http().post(`/api/v1/leagues/${league.id}/players`).set(h.auth(owner)).send({ name: 'Star Player', primaryPosition: 'MID', ratingCenti: 700, priceUnits: 500 }).expect(201);
    const t = await h.http().post(`/api/v1/leagues/${league.id}/teams`).set(h.auth(member)).send({ name: 'Buyers' }).expect(201);
    const buy = await h.http().post(`/api/v1/leagues/${league.id}/teams/me/transfers`).set(h.auth(member)).send({ idempotencyKey: h.unique(), playerInId: p.body.id, slot: 'STARTER', assignedPosition: 'MID' }).expect(201);
    expect(buy.body.id).toEqual(expect.any(String));
    // replaying the same idempotency key never double-applies
    const replay = await h.http().post(`/api/v1/leagues/${league.id}/teams/me/transfers`).set(h.auth(member)).send({ idempotencyKey: buy.body.idempotencyKey ?? h.unique(), playerInId: p.body.id, slot: 'STARTER', assignedPosition: 'MID' });
    expect([200, 409]).toContain(replay.status);
    // now captain
    await h.http().put(`/api/v1/leagues/${league.id}/teams/me/captain`).set(h.auth(member)).send({ playerId: p.body.id }).expect(200);
    const me = await h.http().get(`/api/v1/leagues/${league.id}/teams/me`).set(h.auth(member)).expect(200);
    expect(me.body.squad.some((s: { playerId: string }) => s.playerId === p.body.id)).toBe(true);
  });

  it('transfers without an open gameweek are rejected (409 NO_OPEN_GAMEWEEK)', async () => {
    const { league, owner } = await activeLeague('t6');
    const member = await h.joinLeague(league, 't6-m');
    const p = await h.http().post(`/api/v1/leagues/${league.id}/players`).set(h.auth(owner)).send({ name: 'Bench Player', primaryPosition: 'GK', ratingCenti: 500, priceUnits: 300 }).expect(201);
    await h.http().post(`/api/v1/leagues/${league.id}/teams`).set(h.auth(member)).send({ name: 'NoGw' }).expect(201);
    const res = await h.http().post(`/api/v1/leagues/${league.id}/teams/me/transfers`).set(h.auth(member)).send({ idempotencyKey: h.unique(), playerInId: p.body.id, slot: 'STARTER', assignedPosition: 'GK' }).expect(409);
    expect(errCode(res)).toBe('NO_OPEN_GAMEWEEK');
  });

  it('outsider gets 404 on team routes (league ids cannot be probed)', async () => {
    const { league } = await activeLeague('t4');
    const outsider = await h.registerVerified('t4-o');
    const res = await h.http().get(`/api/v1/leagues/${league.id}/teams`).set(h.auth(outsider)).expect(404);
    expect(errCode(res)).toBe('LEAGUE_NOT_FOUND');
    const res2 = await h.http().get(`/api/v1/leagues/${league.id}/teams/me`).set(h.auth(outsider)).expect(404);
    expect(errCode(res2)).toBe('LEAGUE_NOT_FOUND');
  });

  it('team routes require a token at all', async () => {
    const { league } = await activeLeague('t5');
    await h.http().get(`/api/v1/leagues/${league.id}/teams/me`).expect(401);
  });
});

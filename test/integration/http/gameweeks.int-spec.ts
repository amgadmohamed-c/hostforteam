import { HttpHarness, bootHttp, errCode } from './http-harness';

/** Gameweek lifecycle: create -> open -> lock, with role enforcement. */
describe('gameweeks (HTTP)', () => {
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

  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

  it('lifecycle: create -> open -> lock, listing along the way', async () => {
    const { league, owner } = await activeLeague('gw');
    const member = await h.joinLeague(league, 'gw-m');
    const create = await h.http().post(`/api/v1/leagues/${league.id}/gameweeks`).set(h.auth(owner)).send({ startsAt: iso(2), endsAt: iso(3), transferDeadline: iso(1) }).expect(201);
    expect(create.body.status).toBe('UPCOMING');
    await h.http().get(`/api/v1/leagues/${league.id}/gameweeks`).set(h.auth(member)).expect(200);
    await h.http().get(`/api/v1/leagues/${league.id}/gameweeks/${create.body.id}`).set(h.auth(member)).expect(200);
    await h.http().post(`/api/v1/leagues/${league.id}/gameweeks/${create.body.id}/open`).set(h.auth(owner)).send({}).expect(200);
    await h.http().post(`/api/v1/leagues/${league.id}/gameweeks/${create.body.id}/lock`).set(h.auth(owner)).send({}).expect(200);
  });

  it('members cannot create/open/lock (403 INSUFFICIENT_ROLE); outsiders get 404', async () => {
    const { league, owner } = await activeLeague('gw2');
    const member = await h.joinLeague(league, 'gw2-m');
    const outsider = await h.registerVerified('gw2-o');
    const create = await h.http().post(`/api/v1/leagues/${league.id}/gameweeks`).set(h.auth(owner)).send({ startsAt: iso(2), endsAt: iso(3), transferDeadline: iso(1) }).expect(201);

    const denied = await h.http().post(`/api/v1/leagues/${league.id}/gameweeks`).set(h.auth(member)).send({ startsAt: iso(2), endsAt: iso(3), transferDeadline: iso(1) }).expect(403);
    expect(errCode(denied)).toBe('INSUFFICIENT_ROLE');
    await h.http().post(`/api/v1/leagues/${league.id}/gameweeks/${create.body.id}/open`).set(h.auth(member)).send({}).expect(403);
    const res = await h.http().get(`/api/v1/leagues/${league.id}/gameweeks`).set(h.auth(outsider)).expect(404);
    expect(errCode(res)).toBe('LEAGUE_NOT_FOUND');
  });

  it('invalid dates are rejected with 400', async () => {
    const { league, owner } = await activeLeague('gw3');
    await h.http().post(`/api/v1/leagues/${league.id}/gameweeks`).set(h.auth(owner)).send({ startsAt: 'not-a-date', endsAt: iso(3), transferDeadline: iso(1) }).expect(400);
  });
});

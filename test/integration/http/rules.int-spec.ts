import { HttpHarness, bootHttp } from './http-harness';

/** Rules defaults (public) and league-rules scoped routes. */
describe('rules + league-rules (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  it('GET /rules/defaults is public', async () => {
    await h.http().get('/api/v1/rules/defaults').expect(200);
  });

  it('league rules require membership; preview/overrides require correct roles', async () => {
    const { league, owner } = await h.leagueOwnedBy('r');
    const member = await h.joinLeague(league, 'r-m');
    const outsider = await h.registerVerified('r-o');
    // effective rules readable by member
    await h.http().get(`/api/v1/leagues/${league.id}/rules`).set(h.auth(member)).expect(200);
    await h.http().get(`/api/v1/leagues/${league.id}/rules/versions`).set(h.auth(member)).expect(200);
    // preview is ADMIN+
    await h.http().post(`/api/v1/leagues/${league.id}/rules/preview`).set(h.auth(member)).send({}).expect(403);
    await h.http().post(`/api/v1/leagues/${league.id}/rules/preview`).set(h.auth(owner)).send({ overrides: {} }).expect(200);
    // overrides are OWNER only
    await h.http().put(`/api/v1/leagues/${league.id}/rules/overrides`).set(h.auth(owner)).send({ overrides: {} }).expect(200);
    // outsiders get 404
    await h.http().get(`/api/v1/leagues/${league.id}/rules`).set(h.auth(outsider)).expect(404);
  });
});

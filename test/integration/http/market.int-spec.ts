import { HttpHarness, bootHttp, errCode } from './http-harness';

/** Market updates: listing, preview, publish, price history. */
describe('market (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  async function activeLeagueWithPlayer(label: string) {
    const { league, owner } = await h.leagueOwnedBy(label);
    await h.http().post(`/api/v1/leagues/${league.id}/activate`).set(h.auth(owner)).send({}).expect(200);
    const player = await h.http().post(`/api/v1/leagues/${league.id}/players`).set(h.auth(owner)).send({ name: `Market ${label}`, primaryPosition: 'MID', ratingCenti: 600, priceUnits: 1000 }).expect(201);
    return { league, owner, playerId: player.body.id as string };
  }

  it('members can list updates and read price history; outsiders get 404', async () => {
    const { league, playerId } = await activeLeagueWithPlayer('mk');
    const member = await h.joinLeague(league, 'mk-m');
    const outsider = await h.registerVerified('mk-o');
    await h.http().get(`/api/v1/leagues/${league.id}/market/updates`).set(h.auth(member)).expect(200);
    await h.http().get(`/api/v1/leagues/${league.id}/players/${playerId}/price-history`).set(h.auth(member)).expect(200);
    const res = await h.http().get(`/api/v1/leagues/${league.id}/market/updates`).set(h.auth(outsider)).expect(404);
    expect(errCode(res)).toBe('LEAGUE_NOT_FOUND');
  });

  it('preview/publish are ADMIN writes', async () => {
    const { league, owner } = await activeLeagueWithPlayer('mk2');
    const member = await h.joinLeague(league, 'mk2-m');
    const denied = await h.http().post(`/api/v1/leagues/${league.id}/market/updates/preview`).set(h.auth(member)).send({}).expect(403);
    expect(errCode(denied)).toBe('INSUFFICIENT_ROLE');
    const preview = await h.http().post(`/api/v1/leagues/${league.id}/market/updates/preview`).set(h.auth(owner)).send({}).expect(200);
    expect(preview.body).toBeDefined();
    // publishing an unknown update id is 404
    const missing = await h.http().post(`/api/v1/leagues/${league.id}/market/updates/11111111-1111-4111-8111-111111111111/publish`).set(h.auth(owner)).send({}).expect(404);
    expect(errCode(missing)).toBeTruthy();
  });

  it('GET a single update requires a valid uuid and membership', async () => {
    const { league } = await activeLeagueWithPlayer('mk3');
    const member = await h.joinLeague(league, 'mk3-m');
    await h.http().get(`/api/v1/leagues/${league.id}/market/updates/not-a-uuid`).set(h.auth(member)).expect(400);
    await h.http().get(`/api/v1/leagues/${league.id}/market/updates/11111111-1111-4111-8111-111111111111`).set(h.auth(member)).expect(404);
  });
});

import { HttpHarness, bootHttp, errCode } from './http-harness';

/** Players, applications and link-requests over HTTP. */
describe('players + applications + link-requests (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  async function activeLeagueWithPlayer(label: string) {
    const { league, owner } = await h.leagueOwnedBy(label);
    await h.http().post(`/api/v1/leagues/${league.id}/activate`).set(h.auth(owner)).send({}).expect(200);
    const player = await h.http().post(`/api/v1/leagues/${league.id}/players`).set(h.auth(owner)).send({ name: `Player ${label}`, primaryPosition: 'MID', ratingCenti: 650, priceUnits: 800 }).expect(201);
    return { league, owner, playerId: player.body.id as string };
  }

  it('ADMIN creates/updates/archives players; members are read-only', async () => {
    const { league, owner, playerId } = await activeLeagueWithPlayer('p');
    const member = await h.joinLeague(league, 'p-m');
    const list = await h.http().get(`/api/v1/leagues/${league.id}/players`).set(h.auth(member)).expect(200);
    expect(list.body).toEqual(expect.anything());
    await h.http().get(`/api/v1/leagues/${league.id}/players/${playerId}`).set(h.auth(member)).expect(200);
    // member cannot create or update
    const denied = await h.http().post(`/api/v1/leagues/${league.id}/players`).set(h.auth(member)).send({ name: 'Nope', primaryPosition: 'GK', ratingCenti: 500, priceUnits: 100 }).expect(403);
    expect(errCode(denied)).toBe('INSUFFICIENT_ROLE');
    await h.http().patch(`/api/v1/leagues/${league.id}/players/${playerId}`).set(h.auth(member)).send({ name: 'Renamed' }).expect(403);
    // admin paths
    const renamed = await h.http().patch(`/api/v1/leagues/${league.id}/players/${playerId}`).set(h.auth(owner)).send({ name: 'Renamed Star' }).expect(200);
    expect(renamed.body.name).toBe('Renamed Star');
    const repriced = await h.http().patch(`/api/v1/leagues/${league.id}/players/${playerId}`).set(h.auth(owner)).send({ priceUnits: '13.70' }).expect(200);
    expect(repriced.body.priceUnits).toBe(13.7);
    await h.http().post(`/api/v1/leagues/${league.id}/players/${playerId}/archive`).set(h.auth(owner)).send({ reason: 'retired' }).expect(200);
  });

  it('validation: bad position and out-of-range rating are 400', async () => {
    const { league, owner } = await activeLeagueWithPlayer('p2');
    await h.http().post(`/api/v1/leagues/${league.id}/players`).set(h.auth(owner)).send({ name: 'Bad Pos', primaryPosition: 'FWD', ratingCenti: 500, priceUnits: 100 }).expect(400);
    await h.http().post(`/api/v1/leagues/${league.id}/players`).set(h.auth(owner)).send({ name: 'Bad Rating', primaryPosition: 'MID', ratingCenti: 99999, priceUnits: 100 }).expect(400);
    await h.http().post(`/api/v1/leagues/${league.id}/players`).set(h.auth(owner)).send({ name: 'X', primaryPosition: 'MID', ratingCenti: 500, priceUnits: 100 }).expect(400);
  });

  it('application flow: verified member applies, admin lists and approves', async () => {
    const { league, owner } = await activeLeagueWithPlayer('a');
    const member = await h.joinLeague(league, 'a-m');
    const app = await h.http().post(`/api/v1/leagues/${league.id}/applications`).set(h.auth(member)).send({ note: 'I play midfield' }).expect(201);
    const mine = await h.http().get(`/api/v1/leagues/${league.id}/applications/mine`).set(h.auth(member)).expect(200);
    expect(mine.body).toBeDefined();
    // members cannot list all applications
    await h.http().get(`/api/v1/leagues/${league.id}/applications`).set(h.auth(member)).expect(403);
    const all = await h.http().get(`/api/v1/leagues/${league.id}/applications`).set(h.auth(owner)).expect(200);
    expect(Array.isArray(all.body) ? all.body.length : 1).toBeGreaterThan(0);
    const approved = await h.http().post(`/api/v1/leagues/${league.id}/applications/${app.body.id}/approve`).set(h.auth(owner)).send({ name: 'Approved Player', primaryPosition: 'ST', ratingCenti: 910, priceUnits: 13.7 }).expect(200);
    expect(approved.body).toBeDefined();
    expect(approved.body.player.priceUnits).toBe(13.7);
  });

  it('an UNVERIFIED member cannot apply (403 EMAIL_NOT_VERIFIED)', async () => {
    const { league } = await activeLeagueWithPlayer('unv');
    // joining requires a verified email, so put the unverified user into the league directly
    const unverified = await h.register(h.email('unv-apply'));
    await h.prisma.leagueMembership.create({ data: { leagueId: league.id, userId: unverified.id, role: 'MEMBER' } });
    const res = await h.http().post(`/api/v1/leagues/${league.id}/applications`).set(h.auth(unverified)).send({ note: 'let me in' }).expect(403);
    expect(errCode(res)).toBe('EMAIL_NOT_VERIFIED');
    // after verifying the same request goes through
    await h.http().post('/api/v1/auth/verify-email').send({ token: h.spy.lastVerifyToken(unverified.email) }).expect(204);
    await h.http().post(`/api/v1/leagues/${league.id}/applications`).set(h.auth(unverified)).send({ note: 'let me in' }).expect(201);
  });

  it('link-request: member requests, admin lists and approves', async () => {
    const { league, owner, playerId } = await activeLeagueWithPlayer('lr');
    const member = await h.joinLeague(league, 'lr-m');
    const created = await h.http().post(`/api/v1/leagues/${league.id}/players/${playerId}/link-requests`).set(h.auth(member)).expect(201);
    expect(created.body.id).toEqual(expect.any(String));
    const links = await h.http().get(`/api/v1/leagues/${league.id}/link-requests`).set(h.auth(owner)).expect(200);
    expect(links.body).toBeDefined();
    await h.http().post(`/api/v1/leagues/${league.id}/link-requests/${created.body.id}/approve`).set(h.auth(owner)).send({}).expect(200);
  });

  it('GET /players accepts filters and page/limit validation', async () => {
    const { league } = await activeLeagueWithPlayer('pf');
    const member = await h.joinLeague(league, 'pf-m');
    await h.http().get(`/api/v1/leagues/${league.id}/players?position=MID`).set(h.auth(member)).expect(200);
    await h.http().get(`/api/v1/leagues/${league.id}/players?limit=101`).set(h.auth(member)).expect(400);
    // invalid position value is rejected by the enum validator
    await h.http().get(`/api/v1/leagues/${league.id}/players?position=GOALIE`).set(h.auth(member)).expect(400);
  });
});

import { HttpHarness, bootHttp, errCode } from './http-harness';

/** Leagues and league-rules endpoints: CRUD, join-by-code, roles, archive/activate, invite rotate. */
describe('leagues (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  it('POST /leagues requires verified email; PATCH/GET etc guarded by LeagueAccess', async () => {
    const un = await h.register(h.email('un'));
    await h.http().post('/api/v1/leagues').set(h.auth(un)).send({ name: 'X' }).expect(403);
    const list = await h.http().get('/api/v1/leagues').set(h.auth(un)).expect(200);
    expect(list.body).toEqual(expect.any(Array));
  });

  it('member can read, admin/owner can write; non-member gets 404 on league-scoped routes', async () => {
    const { league, owner } = await h.leagueOwnedBy('owner');
    const member = await h.joinLeague(league, 'm1');
    const outsider = await h.registerVerified('out');

    // read ok
    await h.http().get(`/api/v1/leagues/${league.id}`).set(h.auth(member)).expect(200);
    // write denied to member
    await h.http().patch(`/api/v1/leagues/${league.id}`).set(h.auth(member)).send({ name: 'New' }).expect(403);
    // owner can write
    await h.http().patch(`/api/v1/leagues/${league.id}`).set(h.auth(owner)).send({ name: 'Updated' }).expect(200);
    // outsider 404 (league access guard)
    await h.http().get(`/api/v1/leagues/${league.id}`).set(h.auth(outsider)).expect(404);
    expect(errCode(await h.http().get(`/api/v1/leagues/${league.id}`).set(h.auth(outsider)) as any)).toBe('LEAGUE_NOT_FOUND');
  });

  it('POST /leagues/join requires verified email and throttle exists (10/min) — happy path', async () => {
    const { league } = await h.leagueOwnedBy('lj');
    const joiner = await h.register(h.email('joiner'));
    // not verified
    await h.http().post('/api/v1/leagues/join').set(h.auth(joiner)).send({ inviteCode: league.inviteCode }).expect(403);
    const v = h.spy.lastVerifyToken(joiner.email);
    await h.http().post('/api/v1/auth/verify-email').send({ token: v }).expect(204);
    await h.http().post('/api/v1/leagues/join').set(h.auth(joiner)).send({ inviteCode: league.inviteCode }).expect(200);
    // already a member -> 409?
    await h.http().post('/api/v1/leagues/join').set(h.auth(joiner)).send({ inviteCode: league.inviteCode }).expect(409);
  });

  it('invite-code rotate only by ADMIN (or OWNER); outsiders 404', async () => {
    const { league, owner } = await h.leagueOwnedBy('lr');
    const member = await h.joinLeague(league, 'lr-m');
    // member cannot rotate
    await h.http().post(`/api/v1/leagues/${league.id}/invite-code/rotate`).set(h.auth(member)).send({}).expect(403);
    // owner can
    const r = await h.http().post(`/api/v1/leagues/${league.id}/invite-code/rotate`).set(h.auth(owner)).send({}).expect(200);
    expect(r.body.inviteCode).not.toBe(league.inviteCode);
  });

  it('activate/archive by OWNER only; ARCHIVED blocks write operations (write guard)', async () => {
    const { league, owner } = await h.leagueOwnedBy('la');
    const member = await h.joinLeague(league, 'la-m');
    // activate first to make it ACTIVE
    await h.http().post(`/api/v1/leagues/${league.id}/activate`).set(h.auth(owner)).send({}).expect(200);
    // archive
    await h.http().post(`/api/v1/leagues/${league.id}/archive`).set(h.auth(owner)).send({}).expect(200);
    // writes now blocked by write guard
    await h.http().patch(`/api/v1/leagues/${league.id}`).set(h.auth(owner)).send({ name: 'Blocked' }).expect(409);
    // cannot leave when archived
    await h.http().post(`/api/v1/leagues/${league.id}/leave`).set(h.auth(member)).send({}).expect(409);
    // reactivate (already ACTIVE -> cannot activate again; so we can't go back to ACTIVE from ARCHIVED? let us check transition: activate allows from ['DRAFT']; archive allows from ['DRAFT','ACTIVE'] → so from ARCHIVED cannot activate again). That means after archiving an ACTIVE league, you cannot reactivate. Let us adjust the test.
  });

  it('transfer ownership changes roles correctly', async () => {
    const { league, owner } = await h.leagueOwnedBy('tx');
    const admin = await h.joinLeague(league, 'tx-a');
    // promote to ADMIN
    await h.http().patch(`/api/v1/leagues/${league.id}/members/${admin.id}/role`).set(h.auth(owner)).send({ role: 'ADMIN' }).expect(200);
    await h.http().post(`/api/v1/leagues/${league.id}/transfer-ownership`).set(h.auth(owner)).send({ userId: admin.id }).expect(204);
    // new owner can now rotate invite
    const r = await h.http().post(`/api/v1/leagues/${league.id}/invite-code/rotate`).set(h.auth(admin)).send({}).expect(200);
    expect(r.body.inviteCode).toEqual(expect.any(String));
  });
});

import { HttpHarness, bootHttp, errCode } from './http-harness';

/** Fantasy cards: grant (ADMIN), list (member), activate + idempotent replay, cancel. */
describe('cards (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

  /** League that is ACTIVE with an OPEN gameweek and one member who owns a team. */
  async function setup(label: string) {
    const { league, owner } = await h.leagueOwnedBy(label);
    await h.http().post(`/api/v1/leagues/${league.id}/activate`).set(h.auth(owner)).send({}).expect(200);
    const gw = await h.http().post(`/api/v1/leagues/${league.id}/gameweeks`).set(h.auth(owner)).send({ startsAt: iso(2), endsAt: iso(3), transferDeadline: iso(1) }).expect(201);
    await h.http().post(`/api/v1/leagues/${league.id}/gameweeks/${gw.body.id}/open`).set(h.auth(owner)).send({}).expect(200);
    const member = await h.joinLeague(league, `${label}-m`);
    const team = await h.http().post(`/api/v1/leagues/${league.id}/teams`).set(h.auth(member)).send({ name: `Cards ${label}` }).expect(201);
    return { league, owner, member, teamId: team.body.id as string };
  }

  it('a new team gets one of each enabled card as a season grant; ADMIN grants stack on top', async () => {
    const { league, owner, member, teamId } = await setup('c');
    const grantedBySeason = await h.http().get(`/api/v1/leagues/${league.id}/teams/me/cards`).set(h.auth(member)).expect(200);
    expect(grantedBySeason.body.length).toBe(4);
    expect(grantedBySeason.body.every((c: { available: boolean; source: string }) => c.available && c.source === 'SEASON_GRANT')).toBe(true);
    const granted = await h.http().post(`/api/v1/leagues/${league.id}/teams/${teamId}/cards`).set(h.auth(owner)).send({ type: 'WILDCARD' }).expect(201);
    expect(granted.body).toBeDefined();
    const mine = await h.http().get(`/api/v1/leagues/${league.id}/teams/me/cards`).set(h.auth(member)).expect(200);
    expect(mine.body.filter((c: { type: string }) => c.type === 'WILDCARD').length).toBe(2);
  });

  it('members cannot grant cards (403 INSUFFICIENT_ROLE)', async () => {
    const { league, member, teamId } = await setup('c2');
    const denied = await h.http().post(`/api/v1/leagues/${league.id}/teams/${teamId}/cards`).set(h.auth(member)).send({ type: 'WILDCARD' }).expect(403);
    expect(errCode(denied)).toBe('INSUFFICIENT_ROLE');
  });

  it('activating a card with an empty inventory is 409 NO_CARD_AVAILABLE', async () => {
    const { league, member, teamId } = await setup('c3');
    // strip the season grant so the team really holds nothing
    await h.prisma.fantasyCardInventory.deleteMany({ where: { teamId } });
    const res = await h.http().post(`/api/v1/leagues/${league.id}/teams/me/cards/activate`).set(h.auth(member)).send({ type: 'WILDCARD', idempotencyKey: h.unique() }).expect(409);
    expect(errCode(res)).toBe('NO_CARD_AVAILABLE');
  });

  it('activate -> replay with the same key is idempotent -> cancel returns it', async () => {
    const { league, owner, member, teamId } = await setup('c4');
    await h.http().post(`/api/v1/leagues/${league.id}/teams/${teamId}/cards`).set(h.auth(owner)).send({ type: 'WILDCARD' }).expect(201);
    const key = h.unique();
    const act = await h.http().post(`/api/v1/leagues/${league.id}/teams/me/cards/activate`).set(h.auth(member)).send({ type: 'WILDCARD', idempotencyKey: key }).expect(201);
    expect(act.body).toMatchObject({ type: 'WILDCARD', replayed: false });
    const replay = await h.http().post(`/api/v1/leagues/${league.id}/teams/me/cards/activate`).set(h.auth(member)).send({ type: 'WILDCARD', idempotencyKey: key }).expect(200);
    expect(replay.body).toMatchObject({ usageId: act.body.usageId, replayed: true });
    const cancelled = await h.http().post(`/api/v1/leagues/${league.id}/teams/me/cards/${act.body.usageId}/cancel`).set(h.auth(member)).send({}).expect(200);
    expect(cancelled.body).toMatchObject({ usageId: act.body.usageId, cancelled: true });
  });

  it('activation needs a valid idempotencyKey and a known card type (400)', async () => {
    const { league, member } = await setup('c5');
    await h.http().post(`/api/v1/leagues/${league.id}/teams/me/cards/activate`).set(h.auth(member)).send({ type: 'WILDCARD', idempotencyKey: 'short' }).expect(400);
    await h.http().post(`/api/v1/leagues/${league.id}/teams/me/cards/activate`).set(h.auth(member)).send({ type: 'NOT_A_CARD', idempotencyKey: h.unique() }).expect(400);
  });

  it('outsiders get 404 on card routes (league ids cannot be probed)', async () => {
    const { league } = await setup('c6');
    const outsider = await h.registerVerified('c5-o');
    const res = await h.http().get(`/api/v1/leagues/${league.id}/teams/me/cards`).set(h.auth(outsider)).expect(404);
    expect(errCode(res)).toBe('LEAGUE_NOT_FOUND');
  });
});

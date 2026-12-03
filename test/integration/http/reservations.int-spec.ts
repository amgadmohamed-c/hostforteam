import { HttpHarness, bootHttp, errCode } from './http-harness';

/** Reservations: admin CRUD/publish lifecycle plus member RSVP rules. */
describe('reservations (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const base = () => ({ title: 'Match day', location: 'Cairo Stadium', startsAt: iso(3), timezone: 'Africa/Cairo', rsvpDeadline: iso(2) });

  async function activeLeague(label: string) {
    const { league, owner } = await h.leagueOwnedBy(label);
    await h.http().post(`/api/v1/leagues/${league.id}/activate`).set(h.auth(owner)).send({}).expect(200);
    return { league, owner };
  }

  it('ADMIN creates a DRAFT; members cannot create (403 INSUFFICIENT_ROLE)', async () => {
    const { league, owner } = await activeLeague('rv');
    const member = await h.joinLeague(league, 'rv-m');
    const denied = await h.http().post(`/api/v1/leagues/${league.id}/reservations`).set(h.auth(member)).send(base()).expect(403);
    expect(errCode(denied)).toBe('INSUFFICIENT_ROLE');
    const created = await h.http().post(`/api/v1/leagues/${league.id}/reservations`).set(h.auth(owner)).send(base()).expect(201);
    expect(created.body).toMatchObject({ title: 'Match day', status: 'DRAFT' });
  });

  it('validates dates: past startsAt and rsvpDeadline after startsAt are 422', async () => {
    const { league, owner } = await activeLeague('rv2');
    const past = await h.http().post(`/api/v1/leagues/${league.id}/reservations`).set(h.auth(owner)).send({ ...base(), startsAt: iso(-1) }).expect(422);
    expect(errCode(past)).toBe('INVALID_DATES');
    const inverted = await h.http().post(`/api/v1/leagues/${league.id}/reservations`).set(h.auth(owner)).send({ ...base(), rsvpDeadline: iso(4) }).expect(422);
    expect(errCode(inverted)).toBe('INVALID_DATES');
    const tz = await h.http().post(`/api/v1/leagues/${league.id}/reservations`).set(h.auth(owner)).send({ ...base(), timezone: 'Mars/Olympus' }).expect(422);
    expect(errCode(tz)).toBe('INVALID_TIMEZONE');
    await h.http().post(`/api/v1/leagues/${league.id}/reservations`).set(h.auth(owner)).send({ ...base(), title: 'x' }).expect(400);
  });

  it('publishing moves DRAFT -> PUBLISHED and members can then RSVP-check', async () => {
    const { league, owner } = await activeLeague('rv4');
    const member = await h.joinLeague(league, 'rv4-m');
    const draft = await h.http().post(`/api/v1/leagues/${league.id}/reservations`).set(h.auth(owner)).send(base()).expect(201);
    const published = await h.http().post(`/api/v1/leagues/${league.id}/reservations/${draft.body.id}/publish`).set(h.auth(owner)).send({}).expect(200);
    expect(published.body).toMatchObject({ id: draft.body.id, status: 'PUBLISHED' });
    // a member with no linked player cannot RSVP
    const rsvp = await h.http().put(`/api/v1/leagues/${league.id}/reservations/${draft.body.id}/rsvp`).set(h.auth(member)).send({ status: 'IN' }).expect(403);
    expect(errCode(rsvp)).toBe('NO_LINKED_PLAYER');
    // admin can inspect responses
    await h.http().get(`/api/v1/leagues/${league.id}/reservations/${draft.body.id}/responses`).set(h.auth(owner)).expect(200);
  });

  it('members only see published reservations; admins see drafts too', async () => {
    const { league, owner } = await activeLeague('rv3');
    const member = await h.joinLeague(league, 'rv3-m');
    const draft = await h.http().post(`/api/v1/leagues/${league.id}/reservations`).set(h.auth(owner)).send(base()).expect(201);
    const memberList = await h.http().get(`/api/v1/leagues/${league.id}/reservations`).set(h.auth(member)).expect(200);
    expect(memberList.body.some((r: { id: string }) => r.id === draft.body.id)).toBe(false);
    const adminList = await h.http().get(`/api/v1/leagues/${league.id}/reservations`).set(h.auth(owner)).expect(200);
    expect(adminList.body.some((r: { id: string }) => r.id === draft.body.id)).toBe(true);
    // a member reading the draft directly gets 404
    const hidden = await h.http().get(`/api/v1/leagues/${league.id}/reservations/${draft.body.id}`).set(h.auth(member)).expect(404);
    expect(errCode(hidden)).toBe('RESERVATION_NOT_FOUND');
  });

  it('unknown reservation is 404, malformed id is 400, outsiders get 404', async () => {
    const { league, owner } = await activeLeague('rv5');
    const outsider = await h.registerVerified('rv4-o');
    await h.http().get(`/api/v1/leagues/${league.id}/reservations/not-a-uuid`).set(h.auth(owner)).expect(400);
    const missing = await h.http().get(`/api/v1/leagues/${league.id}/reservations/11111111-1111-4111-8111-111111111111`).set(h.auth(owner)).expect(404);
    expect(errCode(missing)).toBe('RESERVATION_NOT_FOUND');
    const out = await h.http().get(`/api/v1/leagues/${league.id}/reservations`).set(h.auth(outsider)).expect(404);
    expect(errCode(out)).toBe('LEAGUE_NOT_FOUND');
  });
});

import { HttpHarness, bootHttp, errCode } from './http-harness';

/** GET/PATCH /users/me over HTTP. */
describe('users (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  it('GET /users/me returns the caller profile', async () => {
    const u = await h.registerVerified('me');
    const res = await h.http().get('/api/v1/users/me').set(h.auth(u)).expect(200);
    expect(res.body).toMatchObject({ id: u.id, email: u.email, emailVerified: true });
    expect(res.body.profile.displayName).toEqual(expect.any(String));
  });

  it('GET /users/me requires a token (401 TOKEN_MISSING) and rejects garbage tokens (401)', async () => {
    const missing = await h.http().get('/api/v1/users/me').expect(401);
    expect(errCode(missing)).toBe('TOKEN_MISSING');
    await h.http().get('/api/v1/users/me').set('Authorization', 'Bearer nonsense').expect(401);
  });

  it('PATCH /users/me updates displayName, username and bio', async () => {
    const u = await h.registerVerified('patch');
    const res = await h.http().patch('/api/v1/users/me').set(h.auth(u)).send({ displayName: 'New Name', username: `user_${h.unique().slice(0, 8)}`, bio: 'Hello' }).expect(200);
    expect(res.body).toMatchObject({ displayName: 'New Name', bio: 'Hello' });
    const me = await h.http().get('/api/v1/users/me').set(h.auth(u)).expect(200);
    expect(me.body.profile).toMatchObject({ displayName: 'New Name', bio: 'Hello' });
  });

  it('PATCH /users/me validates the username format', async () => {
    const u = await h.registerVerified('patch2');
    const res = await h.http().patch('/api/v1/users/me').set(h.auth(u)).send({ username: 'NOT valid!' }).expect(400);
    expect(errCode(res)).toBe('BAD_REQUEST');
  });

  it('PATCH /users/me rejects a duplicate username with 409 USERNAME_TAKEN', async () => {
    const taken = `taken_${h.unique().slice(0, 8)}`;
    const a = await h.registerVerified('ua');
    await h.http().patch('/api/v1/users/me').set(h.auth(a)).send({ username: taken }).expect(200);
    const b = await h.registerVerified('ub');
    const res = await h.http().patch('/api/v1/users/me').set(h.auth(b)).send({ username: taken }).expect(409);
    expect(errCode(res)).toBe('USERNAME_TAKEN');
  });

  it('rejects unknown fields (whitelist)', async () => {
    const u = await h.registerVerified('patch3');
    await h.http().patch('/api/v1/users/me').set(h.auth(u)).send({ isAdmin: true }).expect(400);
  });
});

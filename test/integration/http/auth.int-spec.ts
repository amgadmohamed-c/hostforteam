import { HttpHarness, PASSWORD, bootHttp, errCode } from './http-harness';

/** Full auth lifecycle over HTTP: register -> verify email -> login -> refresh rotation -> password reset. */
describe('auth (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  describe('POST /auth/register', () => {
    it('creates an unverified account, returns tokens and sends a verification email', async () => {
      const addr = h.email('reg');
      const res = await h.http().post('/api/v1/auth/register').send({ email: addr, password: PASSWORD, displayName: 'Reg User' }).expect(201);
      expect(res.body.user).toMatchObject({ email: addr, emailVerified: false });
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.refreshToken).toEqual(expect.any(String));
      expect(h.spy.lastVerifyToken(addr)).toEqual(expect.any(String));
    });

    it('rejects a duplicate email with 409 EMAIL_TAKEN', async () => {
      const addr = h.email('dup');
      await h.register(addr);
      const res = await h.http().post('/api/v1/auth/register').send({ email: addr, password: PASSWORD, displayName: 'Again' }).expect(409);
      expect(errCode(res)).toBe('EMAIL_TAKEN');
    });

    it('rejects a weak password with 422 WEAK_PASSWORD and creates nothing', async () => {
      const addr = h.email('weak');
      const res = await h.http().post('/api/v1/auth/register').send({ email: addr, password: 'short', displayName: 'Weak' }).expect(422);
      expect(errCode(res)).toBe('WEAK_PASSWORD');
      await h.http().post('/api/v1/auth/login').send({ email: addr, password: 'short' }).expect(401);
    });

    it('rejects a common password with 422 WEAK_PASSWORD', async () => {
      const res = await h.http().post('/api/v1/auth/register').send({ email: h.email('weak2'), password: 'password123', displayName: 'Weak' }).expect(422);
      expect(errCode(res)).toBe('WEAK_PASSWORD');
    });

    it('rejects a bad email and a too-short displayName with 400', async () => {
      await h.http().post('/api/v1/auth/register').send({ email: 'not-an-email', password: PASSWORD, displayName: 'X' }).expect(400);
      await h.http().post('/api/v1/auth/register').send({ email: h.email('dn'), password: PASSWORD, displayName: 'x' }).expect(400);
    });
  });

  describe('POST /auth/verify-email', () => {
    it('verifies with the emailed token and the account can then pass the verified gate', async () => {
      const addr = h.email('vf');
      const u = await h.register(addr);
      const token = h.spy.lastVerifyToken(addr);
      await h.http().post('/api/v1/auth/verify-email').send({ token }).expect(204);
      const me = await h.http().get('/api/v1/users/me').set(h.auth(u)).expect(200);
      expect(me.body.emailVerified).toBe(true);
    });

    it('refuses to verify a league before the token is used (403 EMAIL_NOT_VERIFIED), then allows it', async () => {
      const u = await h.register(h.email('gate'));
      const res = await h.http().post('/api/v1/leagues').set(h.auth(u)).send({ name: 'Gate League' }).expect(403);
      expect(errCode(res)).toBe('EMAIL_NOT_VERIFIED');
      const token = h.spy.lastVerifyToken(u.email);
      await h.http().post('/api/v1/auth/verify-email').send({ token }).expect(204);
      await h.http().post('/api/v1/leagues').set(h.auth(u)).send({ name: 'Gate League' }).expect(201);
    });

    it('a token can only be used once', async () => {
      const addr = h.email('once');
      await h.register(addr);
      const token = h.spy.lastVerifyToken(addr);
      await h.http().post('/api/v1/auth/verify-email').send({ token }).expect(204);
      const res = await h.http().post('/api/v1/auth/verify-email').send({ token }).expect(400);
      expect(errCode(res)).toBe('TOKEN_INVALID');
    });

    it('rejects garbage and unknown tokens with 400 TOKEN_INVALID', async () => {
      const res = await h.http().post('/api/v1/auth/verify-email').send({ token: 'definitely-not-a-token' }).expect(400);
      expect(errCode(res)).toBe('TOKEN_INVALID');
      await h.http().post('/api/v1/auth/verify-email').send({}).expect(400);
    });
  });

  describe('POST /auth/resend-verification', () => {
    it('sends a fresh token and invalidates the previous one', async () => {
      const u = await h.register(h.email('resend'));
      const first = h.spy.lastVerifyToken(u.email);
      await h.http().post('/api/v1/auth/resend-verification').set(h.auth(u)).expect(204);
      const second = h.spy.lastVerifyToken(u.email);
      expect(second).not.toBe(first);
      const old = await h.http().post('/api/v1/auth/verify-email').send({ token: first }).expect(400);
      expect(errCode(old)).toBe('TOKEN_INVALID');
      await h.http().post('/api/v1/auth/verify-email').send({ token: second }).expect(204);
    });

    it('is a no-op for an already verified account', async () => {
      const u = await h.registerVerified('already');
      const before = h.spy.verifications.length;
      await h.http().post('/api/v1/auth/resend-verification').set(h.auth(u)).expect(204);
      expect(h.spy.verifications.length).toBe(before);
    });

    it('requires a token', async () => {
      await h.http().post('/api/v1/auth/resend-verification').expect(401);
    });
  });

  describe('POST /auth/login', () => {
    it('returns tokens and emailVerified=true for a verified account', async () => {
      const u = await h.registerVerified('login');
      const res = await h.http().post('/api/v1/auth/login').send({ email: u.email, password: PASSWORD }).expect(200);
      expect(res.body.user).toMatchObject({ id: u.id, emailVerified: true });
      expect(res.body.accessToken).toEqual(expect.any(String));
    });

    it('rejects wrong password and unknown email identically with 401 INVALID_CREDENTIALS', async () => {
      const u = await h.registerVerified('bad');
      const wrongPass = await h.http().post('/api/v1/auth/login').send({ email: u.email, password: 'Totally-Wrong-Pass!' }).expect(401);
      const unknown = await h.http().post('/api/v1/auth/login').send({ email: h.email('nobody'), password: PASSWORD }).expect(401);
      expect(errCode(wrongPass)).toBe('INVALID_CREDENTIALS');
      expect(errCode(unknown)).toBe('INVALID_CREDENTIALS');
    });

    it('rejects malformed bodies with 400', async () => {
      await h.http().post('/api/v1/auth/login').send({ email: 'nope' }).expect(400);
    });
  });

  describe('POST /auth/refresh', () => {
    it('rotates: the new refresh token works, the old one is rejected', async () => {
      const u = await h.registerVerified('rotate');
      const rotated = await h.http().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(200);
      expect(rotated.body.refreshToken).not.toBe(u.refreshToken);
      const again = await h.http().post('/api/v1/auth/refresh').send({ refreshToken: rotated.body.refreshToken }).expect(200);
      expect(again.body.accessToken).toEqual(expect.any(String));
    });

    it('reuse of a spent refresh token is rejected; after the grace window it burns the whole family', async () => {
      const u = await h.registerVerified('reuse');
      const rotated = await h.http().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(200);
      // straight reuse is always rejected — inside the 10s grace window it is treated as a client race
      const reused = await h.http().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
      expect(errCode(reused)).toBe('REFRESH_REUSED');
      // age the rotation past the grace window: presenting the old token again is now theft
      await h.prisma.authSession.updateMany({ where: { userId: u.id, replacedById: { not: null } }, data: { revokedAt: new Date(Date.now() - 60_000) } });
      const steal = await h.http().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
      expect(errCode(steal)).toBe('REFRESH_REUSED');
      // the whole family is dead, including the rotated token
      const dead = await h.http().post('/api/v1/auth/refresh').send({ refreshToken: rotated.body.refreshToken }).expect(401);
      expect(errCode(dead)).toBe('REFRESH_REUSED');
    });

    it('rejects unknown refresh tokens with 401 REFRESH_INVALID', async () => {
      const res = await h.http().post('/api/v1/auth/refresh').send({ refreshToken: 'made-up-token' }).expect(401);
      expect(errCode(res)).toBe('REFRESH_INVALID');
    });
  });

  describe('POST /auth/logout and /auth/logout-all', () => {
    it('logout kills the session: its refresh token no longer works', async () => {
      const u = await h.registerVerified('out');
      await h.http().post('/api/v1/auth/logout').set(h.auth(u)).send({ refreshToken: u.refreshToken }).expect(204);
      const res = await h.http().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
      expect(errCode(res)).toBe('REFRESH_REUSED');
    });

    it('logout-all kills every session of the user', async () => {
      const u = await h.registerVerified('outall');
      const second = await h.http().post('/api/v1/auth/login').send({ email: u.email, password: PASSWORD }).expect(200);
      await h.http().post('/api/v1/auth/logout-all').set(h.auth(u)).expect(204);
      await h.http().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
      await h.http().post('/api/v1/auth/refresh').send({ refreshToken: second.body.refreshToken }).expect(401);
    });
  });

  describe('password reset flow (POST /auth/forgot-password + /auth/reset-password)', () => {
    it('forgot-password always answers 204 and only emails real accounts', async () => {
      const before = h.spy.resets.length;
      await h.http().post('/api/v1/auth/forgot-password').send({ email: h.email('ghost') }).expect(204);
      expect(h.spy.resets.length).toBe(before);
      const u = await h.registerVerified('reset');
      await h.http().post('/api/v1/auth/forgot-password').send({ email: u.email }).expect(204);
      expect(h.spy.resets.length).toBe(before + 1);
      expect(h.spy.lastResetToken(u.email)).toEqual(expect.any(String));
    });

    it('full reset: new password works, old one fails, sessions are revoked', async () => {
      const u = await h.registerVerified('reset2');
      await h.http().post('/api/v1/auth/forgot-password').send({ email: u.email }).expect(204);
      const token = h.spy.lastResetToken(u.email);
      const next = 'Even-Str0nger-Pass!';
      await h.http().post('/api/v1/auth/reset-password').send({ token, newPassword: next }).expect(204);
      await h.http().post('/api/v1/auth/login').send({ email: u.email, password: PASSWORD }).expect(401);
      const ok = await h.http().post('/api/v1/auth/login').send({ email: u.email, password: next }).expect(200);
      expect(ok.body.user.emailVerified).toBe(true); // reset does not undo verification
      // every pre-reset session is dead
      await h.http().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
    });

    it('a reset token is single-use', async () => {
      const u = await h.registerVerified('reset3');
      await h.http().post('/api/v1/auth/forgot-password').send({ email: u.email }).expect(204);
      const token = h.spy.lastResetToken(u.email);
      await h.http().post('/api/v1/auth/reset-password').send({ token, newPassword: 'First-New-Pass!' }).expect(204);
      const res = await h.http().post('/api/v1/auth/reset-password').send({ token, newPassword: 'Second-New-Pass!' }).expect(400);
      expect(errCode(res)).toBe('TOKEN_INVALID');
    });

    it('resending forgot-password invalidates the previous reset token', async () => {
      const u = await h.registerVerified('reset4');
      await h.http().post('/api/v1/auth/forgot-password').send({ email: u.email }).expect(204);
      const first = h.spy.lastResetToken(u.email);
      await h.http().post('/api/v1/auth/forgot-password').send({ email: u.email }).expect(204);
      const second = h.spy.lastResetToken(u.email);
      expect(second).not.toBe(first);
      await h.http().post('/api/v1/auth/reset-password').send({ token: first, newPassword: 'Nope-This-Is-Old!' }).expect(400);
      await h.http().post('/api/v1/auth/reset-password').send({ token: second, newPassword: 'Yes-This-Is-New!' }).expect(204);
    });

    it('rejects an unknown reset token and a weak new password', async () => {
      const bad = await h.http().post('/api/v1/auth/reset-password').send({ token: 'nope', newPassword: 'Whatever-Long-Pass!' }).expect(400);
      expect(errCode(bad)).toBe('TOKEN_INVALID');
      const u = await h.registerVerified('reset5');
      await h.http().post('/api/v1/auth/forgot-password').send({ email: u.email }).expect(204);
      const token = h.spy.lastResetToken(u.email);
      const weak = await h.http().post('/api/v1/auth/reset-password').send({ token, newPassword: 'short' }).expect(422);
      expect(errCode(weak)).toBe('WEAK_PASSWORD');
    });
  });

  describe('POST /auth/change-password', () => {
    it('changes the password and signs out every other device, keeping the current session', async () => {
      const u = await h.registerVerified('change');
      const other = await h.http().post('/api/v1/auth/login').send({ email: u.email, password: PASSWORD }).expect(200);
      const next = 'Changed-Again-Pass!';
      await h.http().post('/api/v1/auth/change-password').set(h.auth(u)).send({ currentPassword: PASSWORD, newPassword: next }).expect(204);
      await h.http().post('/api/v1/auth/login').send({ email: u.email, password: PASSWORD }).expect(401);
      await h.http().post('/api/v1/auth/login').send({ email: u.email, password: next }).expect(200);
      await h.http().post('/api/v1/auth/refresh').send({ refreshToken: other.body.refreshToken }).expect(401); // other device
      const rotated = await h.http().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(200); // this one survives
      expect(rotated.body.accessToken).toEqual(expect.any(String));
    });

    it('rejects a wrong current password with 403 INVALID_CREDENTIALS', async () => {
      const u = await h.registerVerified('change2');
      const res = await h.http().post('/api/v1/auth/change-password').set(h.auth(u)).send({ currentPassword: 'Wrong-Current-Pass!', newPassword: 'Another-Fine-Pass!' }).expect(403);
      expect(errCode(res)).toBe('INVALID_CREDENTIALS');
    });

    it('rejects a weak new password with 422 and requires auth', async () => {
      const u = await h.registerVerified('change3');
      const weak = await h.http().post('/api/v1/auth/change-password').set(h.auth(u)).send({ currentPassword: PASSWORD, newPassword: 'short' }).expect(422);
      expect(errCode(weak)).toBe('WEAK_PASSWORD');
      await h.http().post('/api/v1/auth/change-password').send({ currentPassword: PASSWORD, newPassword: 'Fine-Enough-Pass!' }).expect(401);
    });
  });
});

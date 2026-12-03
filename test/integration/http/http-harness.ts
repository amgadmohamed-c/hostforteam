import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../../../src/bootstrap';
import { MailPort } from '../../../src/auth/mail.port';
import type { PrismaService } from '../../../src/prisma/prisma.service';

/** Records every email the app "sends" so tests can read verification/reset tokens without SMTP. */
export class MailSpy extends MailPort {
  readonly verifications: Array<{ to: string; token: string }> = [];
  readonly resets: Array<{ to: string; token: string }> = [];
  async sendEmailVerification(to: string, token: string): Promise<void> {
    this.verifications.push({ to, token });
  }
  async sendPasswordReset(to: string, token: string): Promise<void> {
    this.resets.push({ to, token });
  }
  lastVerifyToken(to: string): string | undefined {
    return [...this.verifications].reverse().find((m) => m.to === to)?.token;
  }
  lastResetToken(to: string): string | undefined {
    return [...this.resets].reverse().find((m) => m.to === to)?.token;
  }
}

export const PASSWORD = 'Str0ng-Test-Passw0rd!';

export interface HttpUser {
  id: string;
  email: string;
  accessToken: string;
  refreshToken: string;
}

/**
 * Boots the REAL app (same wiring as main.ts: prefix, pipes, filters, guards) against TEST_DATABASE_URL
 * and exposes it to supertest. Throttling is disabled by default so tests can hammer auth endpoints;
 * `bootHttp({ throttle: true })` keeps it for rate-limit specs.
 */
export async function bootHttp(opts: { throttle?: boolean } = {}) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL as string;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'a'.repeat(40);
  process.env.JWT_REFRESH_SECRET = 'b'.repeat(40);
  // env is validated when AppModule is evaluated, so import only after setting it
  const { AppModule } = await import('../../../src/app.module');
  const spy = new MailSpy();
  // ThrottlerGuard is registered via APP_GUARD/useClass, which overrideGuard cannot match,
  // so neutralize it on the prototype instead (route-level @Throttle included). opt in with { throttle: true }.
  const throttleSpy = opts.throttle ? undefined : jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true as never);
  const mod: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailPort)
    .useValue(spy)
    .compile();
  const app = mod.createNestApplication() as INestApplication;
  configureApp(app as never, { trustProxy: 0, corsOrigins: [] });
  await app.init();
  // Listen explicitly on an ephemeral port. If the server is not listening supertest
  // lazily starts (and later closes) it, which races across sequential requests
  // (formatServerUrl reads a null address). Owning the lifecycle avoids that.
  await app.listen(0, '127.0.0.1');

  const http = () => request(app.getHttpServer());
  const get = <T>(cls: new (...a: any[]) => T): T => mod.get(cls, { strict: false });
  const [{ PrismaService }] = await Promise.all([import('../../../src/prisma/prisma.service')]);
  const prisma = get(PrismaService) as PrismaService;

  let seq = 0;
  const unique = () => `${Date.now().toString(36)}-${(seq++).toString(36)}-${randomUUID().slice(0, 6)}`;
  const email = (label = 'u') => `${label}-${unique()}@test.local`;
  const auth = (u: HttpUser | string) => ({ Authorization: `Bearer ${typeof u === 'string' ? u : u.accessToken}` });

  async function register(addr: string, password = PASSWORD, displayName = 'Test User'): Promise<HttpUser> {
    const res = await http().post('/api/v1/auth/register').send({ email: addr, password, displayName }).expect(201);
    return { id: res.body.user.id as string, email: addr, accessToken: res.body.accessToken as string, refreshToken: res.body.refreshToken as string };
  }

  /** Registers a user and verifies the email through the real HTTP flow (token read from the mail spy). */
  async function registerVerified(label = 'u'): Promise<HttpUser> {
    const addr = email(label);
    const u = await register(addr);
    const token = spy.lastVerifyToken(addr);
    if (!token) throw new Error(`no verification email captured for ${addr}`);
    await http().post('/api/v1/auth/verify-email').send({ token }).expect(204);
    return u;
  }

  async function login(addr: string, password = PASSWORD): Promise<HttpUser> {
    const res = await http().post('/api/v1/auth/login').send({ email: addr, password }).expect(200);
    return { id: res.body.user.id as string, email: addr, accessToken: res.body.accessToken as string, refreshToken: res.body.refreshToken as string };
  }

  /** Active league owned by a freshly registered+verified user. Returns the league body (has inviteCode, id). */
  async function createLeague(owner: HttpUser, name?: string) {
    const res = await http().post('/api/v1/leagues').set(auth(owner)).send({ name: name ?? `League ${unique()}` }).expect(201);
    return res.body as { id: string; inviteCode: string; ownerId: string; status: string };
  }

  /** Registers+verifies a user and creates their active league in one go. */
  async function leagueOwnedBy(label = 'owner') {
    const owner = await registerVerified(label);
    const league = await createLeague(owner);
    return { owner, league };
  }

  /** Adds a verified member to an existing league via its invite code; returns the member. */
  async function joinLeague(league: { inviteCode: string }, label = 'member'): Promise<HttpUser> {
    const member = await registerVerified(label);
    await http().post('/api/v1/leagues/join').set(auth(member)).send({ inviteCode: league.inviteCode }).expect(200);
    return member;
  }

  return {
    app, http, prisma, spy, mod,
    unique, email, auth, register, registerVerified, login, createLeague, leagueOwnedBy, joinLeague,
    close: async () => {
      throttleSpy?.mockRestore();
      await app.close();
    },
  };
}

export type HttpHarness = Awaited<ReturnType<typeof bootHttp>>;

/** The standard error envelope every failing route returns. */
export const errCode = (res: { body: { error?: { code?: string } } }) => res.body.error?.code;

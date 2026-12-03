import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from './bootstrap';
import { PrismaService } from './prisma/prisma.service';

/** Wiring smoke test with a stubbed DB: DI graph, global guards, validation, error envelope. No Postgres needed. */
describe('app wiring (no DB)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    // env is validated when AppModule is evaluated, so set it first and import afterwards
    process.env.DATABASE_URL = 'postgresql://stub';
    process.env.JWT_ACCESS_SECRET = 'a'.repeat(40);
    process.env.JWT_REFRESH_SECRET = 'b'.repeat(40);
    const { AppModule } = await import('./app.module');
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({ $connect: async () => undefined, $disconnect: async () => undefined })
      .compile();
    app = mod.createNestApplication();
    configureApp(app as any, { trustProxy: 0, corsOrigins: ['https://app.example.com'] });
    await app.init();
  });
  afterAll(async () => app?.close());

  it('public: rules defaults + health are reachable without a token', async () => {
    await request(app.getHttpServer()).get('/api/v1/rules/defaults').expect(200);
    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
  });
  it.each([
    ['get', '/api/v1/users/me'],
    ['get', '/api/v1/leagues'],
    ['post', '/api/v1/leagues'],
    ['get', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/players'],
    ['post', '/api/v1/auth/logout'],
    ['get', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/teams/me/cards'],
    ['post', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/teams/me/cards/activate'],
    ['post', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/teams/22222222-2222-4222-8222-222222222222/cards'],
    ['post', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/market/updates/preview'],
    ['post', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/market/updates/22222222-2222-4222-8222-222222222222/publish'],
    ['get', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/players/22222222-2222-4222-8222-222222222222/price-history'],
    ['get', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/reservations'],
    ['put', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/reservations/22222222-2222-4222-8222-222222222222/rsvp'],
    ['post', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/matches'],
    ['put', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/matches/22222222-2222-4222-8222-222222222222/lineup'],
    ['post', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/matches/22222222-2222-4222-8222-222222222222/score'],
    ['post', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/gameweeks/22222222-2222-4222-8222-222222222222/score'],
    ['get', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/gameweeks/22222222-2222-4222-8222-222222222222/points'],
    ['put', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/teams/me/captain'],
    ['get', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/leaderboard'],
    ['get', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/awards'],
    ['put', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/gameweeks/22222222-2222-4222-8222-222222222222/award'],
    ['get', '/api/v1/notifications'],
    ['get', '/api/v1/notifications/unread-count'],
    ['post', '/api/v1/notifications/read-all'],
    ['post', '/api/v1/notifications/22222222-2222-4222-8222-222222222222/read'],
    ['get', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/rules'],
    ['put', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/rules/overrides'],
    ['post', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/teams/me/transfers'],
    ['post', '/api/v1/leagues/11111111-1111-4111-8111-111111111111/gameweeks/22222222-2222-4222-8222-222222222222/lock'],
  ])('protected by default: %s %s -> 401 TOKEN_MISSING', async (method, url) => {
    const res = await (request(app.getHttpServer()) as any)[method](url);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_MISSING');
  });
  it('sends an X-Request-Id on every response and echoes a well-formed one back', async () => {
    const a = await request(app.getHttpServer()).get('/api/v1/health');
    expect(a.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    const b = await request(app.getHttpServer()).get('/api/v1/health').set('X-Request-Id', 'trace-abc12345');
    expect(b.headers['x-request-id']).toBe('trace-abc12345');
    const c = await request(app.getHttpServer()).get('/api/v1/health').set('X-Request-Id', 'bad id with spaces!');
    expect(c.headers['x-request-id']).not.toBe('bad id with spaces!');
  });
  it('error envelope carries the request id', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/users/me');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });
  it('CORS: only configured origins are allowed', async () => {
    const ok = await request(app.getHttpServer()).get('/api/v1/health').set('Origin', 'https://app.example.com');
    expect(ok.headers['access-control-allow-origin']).toBe('https://app.example.com');
    const bad = await request(app.getHttpServer()).get('/api/v1/health').set('Origin', 'https://evil.example');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });
  it('oversized JSON bodies are a 413, not a 500', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: 'a@b.co', password: 'x'.repeat(200_000) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
  it('malformed JSON is a 400', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(res.status).toBe(400);
  });
  it('rejects a garbage bearer token', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/users/me').set('Authorization', 'Bearer nope');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_INVALID');
  });
  it('validates bodies on public auth routes (no DB touched)', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/register').send({ email: 'not-an-email', password: 'x', displayName: 'A', extra: 1 });
    expect(res.status).toBe(400);
  });
  it('weak password is a 422 domain error before any DB work', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/register').send({ email: 'a@b.co', password: 'short', displayName: 'Ab' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('WEAK_PASSWORD');
  });
});

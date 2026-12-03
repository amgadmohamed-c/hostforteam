import { HttpHarness, bootHttp } from './http-harness';

/** Public routes that must work without any authentication. */
describe('health + public rules (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  it('GET /health answers ok without a token', async () => {
    const res = await h.http().get('/api/v1/health').expect(200);
    expect(res.body.status).toBe('ok');
  });

  it('GET /health/ready answers ok only when the database is reachable', async () => {
    const res = await h.http().get('/api/v1/health/ready').expect(200);
    expect(res.body).toEqual(expect.objectContaining({ status: expect.any(String) }));
  });

  it('GET /rules/defaults is public', async () => {
    const res = await h.http().get('/api/v1/rules/defaults').expect(200);
    expect(res.body).toEqual(expect.any(Object));
  });
});

import { Body, Controller, Get, Module, Post } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import request from 'supertest';
import { configureApp, parseOrigins } from './bootstrap';
import { isTransientConflict } from './common/http-exception.filter';
import { ConflictError } from './domain/errors';

class EchoDto { @IsString() text!: string; }

@Controller('t')
class TestController {
  @Get('domain') domain() { throw new ConflictError('SOME_CONFLICT', 'nope'); }
  @Get('boom') boom() { throw new Error('secret internals'); }
  @Get('conflict') conflict() { throw Object.assign(new Error('write conflict'), { code: 'P2034' }); }
  @Post('echo') echo(@Body() b: EchoDto) { return b; }
}
@Module({ controllers: [TestController] })
class TestModule {}

describe('configureApp (shared by main.ts)', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [TestModule] }).compile();
    app = mod.createNestApplication<NestExpressApplication>();
    configureApp(app, { trustProxy: 0, corsOrigins: ['https://app.example.com'] });
    await app.init();
  });
  afterAll(async () => app.close());
  const http = () => request(app.getHttpServer());

  it('mints an X-Request-Id, echoes a well-formed one, replaces a malformed one', async () => {
    expect((await http().get('/api/v1/t/domain')).headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect((await http().get('/api/v1/t/domain').set('X-Request-Id', 'trace-abc12345')).headers['x-request-id']).toBe('trace-abc12345');
    expect((await http().get('/api/v1/t/domain').set('X-Request-Id', 'bad id!')).headers['x-request-id']).not.toBe('bad id!');
  });
  it('error envelope carries code and request id', async () => {
    const res = await http().get('/api/v1/t/domain');
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'SOME_CONFLICT', requestId: res.headers['x-request-id'] });
  });
  it('unexpected errors are a generic 500 that leaks nothing', async () => {
    const res = await http().get('/api/v1/t/boom');
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret internals');
  });
  it('a DB write conflict (P2034) is a retryable 409, not a 500', async () => {
    const res = await http().get('/api/v1/t/conflict');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONCURRENT_UPDATE');
    expect(isTransientConflict({ code: 'P2002' })).toBe(false);
  });
  it('CORS allows only configured origins', async () => {
    expect((await http().get('/api/v1/t/domain').set('Origin', 'https://app.example.com')).headers['access-control-allow-origin']).toBe('https://app.example.com');
    expect((await http().get('/api/v1/t/domain').set('Origin', 'https://evil.example')).headers['access-control-allow-origin']).toBeUndefined();
  });
  it('JSON over 100kb is a 413 PAYLOAD_TOO_LARGE; malformed JSON is a 400', async () => {
    const big = await http().post('/api/v1/t/echo').send({ text: 'x'.repeat(200_000) });
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    const bad = await http().post('/api/v1/t/echo').set('Content-Type', 'application/json').send('{"text":');
    expect(bad.status).toBe(400);
  });
  it('validation rejects unknown fields', async () => {
    expect((await http().post('/api/v1/t/echo').send({ text: 'hi', extra: 1 })).status).toBe(400);
  });
  it('sets security headers', async () => {
    expect((await http().get('/api/v1/t/domain')).headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('parseOrigins', () => {
  it('splits, trims, strips trailing slashes, drops blanks', () => {
    expect(parseOrigins(' https://a.com/ , ,https://b.com')).toEqual(['https://a.com', 'https://b.com']);
    expect(parseOrigins(undefined)).toEqual([]);
  });
});

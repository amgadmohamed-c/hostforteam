import { validateEnv } from './env';

const base = { DATABASE_URL: 'postgresql://x', JWT_ACCESS_SECRET: 'a'.repeat(40), JWT_REFRESH_SECRET: 'b'.repeat(40) };
const prod = { ...base, NODE_ENV: 'production', SMTP_URL: 'smtps://u:p@smtp.example.com:465' };

describe('validateEnv', () => {
  it('accepts a minimal dev environment', () => expect(validateEnv(base).CORS_ORIGINS).toBe(''));
  it('rejects bad CORS origins and wildcard CORS in production', () => {
    expect(() => validateEnv({ ...base, CORS_ORIGINS: 'not a url' })).toThrow(/CORS_ORIGINS/);
    expect(() => validateEnv({ ...prod, CORS_ORIGINS: '*' })).toThrow(/CORS_ORIGINS/);
    expect(validateEnv({ ...prod, CORS_ORIGINS: 'https://app.example.com, https://admin.example.com/' }).NODE_ENV).toBe('production');
  });
  it('production refuses dev placeholder secrets and missing SMTP', () => {
    expect(() => validateEnv({ ...prod, JWT_ACCESS_SECRET: 'dev-only-' + 'a'.repeat(40) })).toThrow(/placeholder/);
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(/SMTP_URL/);
  });
  it('access and refresh secrets must differ', () => {
    expect(() => validateEnv({ ...base, JWT_REFRESH_SECRET: base.JWT_ACCESS_SECRET })).toThrow(/differ/);
  });
});

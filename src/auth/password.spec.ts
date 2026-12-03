import { hashPassword, verifyPassword } from './password';
import { passwordProblem } from './password-policy';
import { newOpaqueToken, sha256Hex } from './tokens';
import { validateEnv } from '../config/env';

describe('password hashing', () => {
  it('verifies the right password and rejects the wrong one', async () => {
    const h = await hashPassword('correct horse battery');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('correct horse battery', h)).toBe(true);
    expect(await verifyPassword('wrong horse battery', h)).toBe(false);
  });
  it('salts: same password hashes differently', async () => {
    expect(await hashPassword('same-password-123')).not.toBe(await hashPassword('same-password-123'));
  });
  it('rejects malformed stored hashes instead of throwing', async () => {
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });
});

describe('password policy', () => {
  it('enforces length and rejects common/email-derived passwords', () => {
    expect(passwordProblem('short')).toMatch(/at least/);
    expect(passwordProblem('password123')).toMatch(/common/);
    expect(passwordProblem('mohamed2026!!', 'mohamed@x.com')).toMatch(/email/);
    expect(passwordProblem('a-long-unrelated-phrase', 'mohamed@x.com')).toBeNull();
  });
});

describe('tokens', () => {
  it('are unique, url-safe, and hash deterministically', () => {
    const a = newOpaqueToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(newOpaqueToken());
    expect(sha256Hex(a)).toBe(sha256Hex(a));
    expect(sha256Hex(a)).toHaveLength(64);
  });
});

describe('env validation', () => {
  const base = {
    DATABASE_URL: 'postgresql://x',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
  };
  it('applies defaults', () => expect(validateEnv(base).ACCESS_TOKEN_TTL_SECONDS).toBe(900));
  it('rejects short or identical secrets', () => {
    expect(() => validateEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/Invalid environment/);
    expect(() => validateEnv({ ...base, JWT_REFRESH_SECRET: base.JWT_ACCESS_SECRET })).toThrow(/differ/);
  });
  it('rejects dev placeholder secrets in production', () => {
    const dev = { ...base, JWT_ACCESS_SECRET: 'dev-only-' + 'x'.repeat(30) };
    expect(() => validateEnv({ ...dev, NODE_ENV: 'production' })).toThrow(/placeholder/);
    expect(() => validateEnv({ ...dev, NODE_ENV: 'development' })).not.toThrow();
  });
});

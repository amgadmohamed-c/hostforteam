import { ConfigService } from '@nestjs/config';
import { ForbiddenError, UnauthorizedError } from '../domain/errors';
import { passwordResetEmail, resetLink, verificationEmail, verifyLink } from './email-templates';
import { MailService } from './mail.port';
import { REQUIRE_VERIFIED, VerifiedEmailGuard } from './verified-email.guard';

describe('email templates', () => {
  it('builds links without double slashes and url-encodes the token', () => {
    expect(verifyLink('https://app.test/', 'a+b/c=')).toBe('https://app.test/verify-email?token=a%2Bb%2Fc%3D');
    expect(resetLink('https://app.test', 'x')).toBe('https://app.test/reset-password?token=x');
  });
  it('puts the link in both text and html and escapes html', () => {
    const m = verificationEmail('https://app.test', 'tok');
    expect(m.text).toContain('https://app.test/verify-email?token=tok');
    expect(m.html).toContain('href="https://app.test/verify-email?token=tok"');
    expect(passwordResetEmail('https://app.test?x="<', 't').html).not.toContain('"<');
  });
});

describe('MailService without SMTP', () => {
  it('does not throw and sends nothing', async () => {
    const cfg = new ConfigService({ APP_BASE_URL: 'https://app.test', MAIL_FROM: 'x <x@x.co>' });
    const mail = new MailService(cfg);
    await expect(mail.sendPasswordReset('a@b.co', 't')).resolves.toBeUndefined();
  });
});

describe('VerifiedEmailGuard', () => {
  const ctx = (userId?: string) =>
    ({ getHandler: () => 1, getClass: () => 2, switchToHttp: () => ({ getRequest: () => ({ user: userId ? { id: userId } : undefined }) }) }) as never;
  const make = (flagged: boolean, row: unknown) =>
    new VerifiedEmailGuard(
      { getAllAndOverride: (k: string) => (k === REQUIRE_VERIFIED ? flagged : undefined) } as never,
      { user: { findUnique: async () => row } } as never,
    );

  it('ignores routes that are not flagged', async () => expect(await make(false, null).canActivate(ctx('u'))).toBe(true));
  it('allows verified users', async () => expect(await make(true, { emailVerifiedAt: new Date(), deletedAt: null }).canActivate(ctx('u'))).toBe(true));
  it('blocks unverified users with EMAIL_NOT_VERIFIED', async () => {
    await expect(make(true, { emailVerifiedAt: null, deletedAt: null }).canActivate(ctx('u'))).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });
    await expect(make(true, { emailVerifiedAt: null, deletedAt: null }).canActivate(ctx('u'))).rejects.toBeInstanceOf(ForbiddenError);
  });
  it('rejects deleted or anonymous callers', async () => {
    await expect(make(true, { emailVerifiedAt: new Date(), deletedAt: new Date() }).canActivate(ctx('u'))).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(make(true, null).canActivate(ctx())).rejects.toBeInstanceOf(UnauthorizedError);
  });
});

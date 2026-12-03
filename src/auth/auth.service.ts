import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { ConflictError, DomainError, UnauthorizedError } from '../domain/errors';
import { PrismaService } from '../prisma/prisma.service';
import { MailPort } from './mail.port';
import { dummyHash, hashPassword, verifyPassword } from './password';
import { passwordProblem } from './password-policy';
import { newOpaqueToken, sha256Hex } from './tokens';

export interface ClientInfo {
  userAgent?: string;
  ip?: string;
}
export interface TokenPair {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

const EMAIL_VERIFY_TTL_MS = 24 * 3600_000;
const PASSWORD_RESET_TTL_MS = 60 * 60_000;
/** A rotated refresh token re-presented within this window is a client race, not theft. */
const ROTATION_GRACE_MS = 10_000;

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly mail: MailPort,
  ) {}

  // ----------------------------------------------------------------- register
  async register(input: { email: string; password: string; displayName: string }, client: ClientInfo) {
    const email = normalizeEmail(input.email);
    const problem = passwordProblem(input.password, email);
    if (problem) throw new DomainError('WEAK_PASSWORD', problem, 422);
    const passwordHash = await hashPassword(input.password);
    const verifyToken = newOpaqueToken();

    let user;
    try {
      user = await this.prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: { email, passwordHash, profile: { create: { displayName: input.displayName.trim() } } },
        });
        await tx.emailVerificationToken.create({
          data: { userId: u.id, tokenHash: sha256Hex(verifyToken), expiresAt: new Date(Date.now() + EMAIL_VERIFY_TTL_MS) },
        });
        return u;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictError('EMAIL_TAKEN', 'An account with this email already exists');
      }
      throw e;
    }
    await this.mail.sendEmailVerification(email, verifyToken);
    const tokens = await this.issueSession(user.id, randomUUID(), client);
    return { user: { id: user.id, email: user.email, emailVerified: false }, ...tokens };
  }

  // -------------------------------------------------------------------- login
  async login(input: { email: string; password: string }, client: ClientInfo) {
    const user = await this.prisma.user.findUnique({ where: { email: normalizeEmail(input.email) } });
    // Always burn one scrypt so unknown-email and wrong-password take the same time.
    const ok = await verifyPassword(input.password, user && !user.deletedAt ? user.passwordHash : await dummyHash());
    if (!user || user.deletedAt || !ok) throw new UnauthorizedError('INVALID_CREDENTIALS', 'Invalid email or password');
    const tokens = await this.issueSession(user.id, randomUUID(), client);
    return { user: { id: user.id, email: user.email, emailVerified: user.emailVerifiedAt !== null }, ...tokens };
  }

  // ------------------------------------------------------------------ refresh
  async refresh(refreshToken: string, client: ClientInfo): Promise<TokenPair> {
    const session = await this.prisma.authSession.findUnique({ where: { refreshTokenHash: sha256Hex(refreshToken) } });
    if (!session) throw new UnauthorizedError('REFRESH_INVALID', 'Invalid refresh token');

    const now = new Date();
    if (session.revokedAt || session.replacedById) {
      const rotatedRecently =
        session.replacedById && session.revokedAt && now.getTime() - session.revokedAt.getTime() < ROTATION_GRACE_MS;
      if (!rotatedRecently) await this.revokeFamily(session.familyId); // reuse detected: burn the whole family
      throw new UnauthorizedError('REFRESH_REUSED', 'Refresh token already used; please sign in again');
    }
    if (session.expiresAt <= now) throw new UnauthorizedError('REFRESH_EXPIRED', 'Refresh token expired');

    const user = await this.prisma.user.findUnique({ where: { id: session.userId } });
    if (!user || user.deletedAt) throw new UnauthorizedError('REFRESH_INVALID', 'Invalid refresh token');

    return this.prisma.$transaction(async (tx) => {
      const next = await this.createSessionRow(tx, session.userId, session.familyId, client);
      // Conditional update: of two concurrent refreshes with the same token exactly one wins.
      const won = await tx.authSession.updateMany({
        where: { id: session.id, revokedAt: null, replacedById: null },
        data: { revokedAt: now, replacedById: next.row.id },
      });
      if (won.count !== 1) throw new UnauthorizedError('REFRESH_REUSED', 'Refresh token already used; please sign in again');
      return this.toPair(session.userId, session.familyId, next);
    });
  }

  // ------------------------------------------------------------------- logout
  /** Ends the caller's session chain. With a refresh token, that exact chain; otherwise the access token's family. */
  async logout(userId: string, familyId: string, refreshToken?: string): Promise<void> {
    let family = familyId;
    if (refreshToken) {
      const s = await this.prisma.authSession.findUnique({ where: { refreshTokenHash: sha256Hex(refreshToken) } });
      if (s && s.userId === userId) family = s.familyId;
    }
    await this.prisma.authSession.updateMany({
      where: { userId, familyId: family, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async logoutAll(userId: string): Promise<void> {
    await this.prisma.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  // ----------------------------------------------------------- email verification
  async verifyEmail(token: string): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.emailVerificationToken.findUnique({ where: { tokenHash: sha256Hex(token) } });
      if (!row || row.expiresAt <= now) throw new DomainError('TOKEN_INVALID', 'Invalid or expired token', 400);
      const claimed = await tx.emailVerificationToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
      if (claimed.count !== 1) throw new DomainError('TOKEN_INVALID', 'Invalid or expired token', 400);
      await tx.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: now } });
    });
  }

  async resendVerification(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt || user.emailVerifiedAt) return;
    const token = newOpaqueToken();
    await this.prisma.$transaction([
      // invalidate older unused tokens so only the newest link works
      this.prisma.emailVerificationToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } }),
      this.prisma.emailVerificationToken.create({
        data: { userId, tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + EMAIL_VERIFY_TTL_MS) },
      }),
    ]);
    await this.mail.sendEmailVerification(user.email, token);
  }

  // ----------------------------------------------------------- password reset
  /** Always resolves the same way so the endpoint cannot be used to enumerate accounts. */
  async forgotPassword(emailRaw: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email: normalizeEmail(emailRaw) } });
    if (!user || user.deletedAt) return;
    const token = newOpaqueToken();
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
      this.prisma.passwordResetToken.create({
        data: { userId: user.id, tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS) },
      }),
    ]);
    // Not awaited: SMTP latency would otherwise reveal whether the account exists. MailService never rejects.
    void this.mail.sendPasswordReset(user.email, token);
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const now = new Date();
    const row = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: { user: true },
    });
    if (!row || row.usedAt || row.expiresAt <= now || row.user.deletedAt) {
      throw new DomainError('TOKEN_INVALID', 'Invalid or expired token', 400);
    }
    const problem = passwordProblem(newPassword, row.user.email);
    if (problem) throw new DomainError('WEAK_PASSWORD', problem, 422);
    const passwordHash = await hashPassword(newPassword);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
      if (claimed.count !== 1) throw new DomainError('TOKEN_INVALID', 'Invalid or expired token', 400);
      await tx.user.update({ where: { id: row.userId }, data: { passwordHash } });
      await tx.authSession.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: now } });
    });
  }

  async changePassword(userId: string, familyId: string, current: string, next: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(current, user.passwordHash))) {
      throw new DomainError('INVALID_CREDENTIALS', 'Current password is incorrect', 403);
    }
    const problem = passwordProblem(next, user.email);
    if (problem) throw new DomainError('WEAK_PASSWORD', problem, 422);
    const passwordHash = await hashPassword(next);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      // sign out every other device, keep this one
      this.prisma.authSession.updateMany({
        where: { userId, revokedAt: null, familyId: { not: familyId } },
        data: { revokedAt: new Date() },
      }),
    ]);
  }

  // ----------------------------------------------------------------- internals
  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.authSession.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  private issueSession(userId: string, familyId: string, client: ClientInfo): Promise<TokenPair> {
    return this.prisma.$transaction(async (tx) => this.toPair(userId, familyId, await this.createSessionRow(tx, userId, familyId, client)));
  }

  private async createSessionRow(tx: Prisma.TransactionClient, userId: string, familyId: string, client: ClientInfo) {
    const refreshToken = newOpaqueToken();
    const ttlDays = this.config.getOrThrow<number>('REFRESH_TOKEN_TTL_DAYS');
    const row = await tx.authSession.create({
      data: {
        userId,
        familyId,
        refreshTokenHash: sha256Hex(refreshToken),
        expiresAt: new Date(Date.now() + ttlDays * 86_400_000),
        userAgent: client.userAgent?.slice(0, 300),
        ip: client.ip,
      },
    });
    return { row, refreshToken };
  }

  private async toPair(userId: string, familyId: string, s: { row: { expiresAt: Date }; refreshToken: string }): Promise<TokenPair> {
    const ttl = this.config.getOrThrow<number>('ACCESS_TOKEN_TTL_SECONDS');
    const accessToken = await this.jwt.signAsync(
      { sub: userId, fam: familyId, typ: 'access' },
      { secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'), algorithm: 'HS256', expiresIn: ttl },
    );
    return { accessToken, accessTokenExpiresIn: ttl, refreshToken: s.refreshToken, refreshTokenExpiresAt: s.row.expiresAt };
  }
}

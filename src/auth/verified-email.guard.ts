import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ForbiddenError, UnauthorizedError } from '../domain/errors';
import { PrismaService } from '../prisma/prisma.service';
import { AuthedRequest } from './auth-user';

export const REQUIRE_VERIFIED = 'requireVerifiedEmail';
/** Route needs a verified email. Used as @RequireVerifiedEmail() together with @UseGuards(VerifiedEmailGuard). */
export const RequireVerifiedEmail = () => SetMetadata(REQUIRE_VERIFIED, true);

@Injectable()
export class VerifiedEmailGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!this.reflector.getAllAndOverride<boolean>(REQUIRE_VERIFIED, [ctx.getHandler(), ctx.getClass()])) return true;
    const id = ctx.switchToHttp().getRequest<AuthedRequest>().user?.id;
    if (!id) throw new UnauthorizedError();
    const u = await this.prisma.user.findUnique({ where: { id }, select: { emailVerifiedAt: true, deletedAt: true } });
    if (!u || u.deletedAt) throw new UnauthorizedError('TOKEN_INVALID', 'Invalid or expired access token');
    if (!u.emailVerifiedAt) throw new ForbiddenError('EMAIL_NOT_VERIFIED', 'Verify your email address to do this');
    return true;
  }
}

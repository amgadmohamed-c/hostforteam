import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedError } from '../domain/errors';
import { AuthedRequest } from './auth-user';
import { IS_PUBLIC } from './public.decorator';

interface AccessClaims {
  sub: string;
  fam: string;
  typ: 'access';
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedError('TOKEN_MISSING', 'Missing bearer token');
    try {
      const claims = await this.jwt.verifyAsync<AccessClaims>(header.slice(7), {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        algorithms: ['HS256'],
      });
      if (claims.typ !== 'access') throw new Error('wrong token type');
      req.user = { id: claims.sub, familyId: claims.fam };
      return true;
    } catch {
      throw new UnauthorizedError('TOKEN_INVALID', 'Invalid or expired access token');
    }
  }
}

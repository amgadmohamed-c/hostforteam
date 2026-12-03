import { CanActivate, ExecutionContext, Injectable, SetMetadata, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LeagueStatus } from '@prisma/client';
import { Request } from 'express';
import { AuthedRequest } from '../auth/auth-user';
import { Role } from '../domain/leagues/membership-policy';
import { ConflictError, ForbiddenError, NotFoundError } from '../domain/errors';
import { PrismaService } from '../prisma/prisma.service';

export const LEAGUE_ACCESS = 'leagueAccess';
export interface LeagueAccessMeta {
  min: Role;
  write: boolean;
}
/** min = lowest role allowed; write = also refuse when the league is archived. */
export const LeagueAccess = (min: Role = 'MEMBER', opts: { write?: boolean } = {}) =>
  SetMetadata(LEAGUE_ACCESS, { min, write: opts.write ?? false } satisfies LeagueAccessMeta);

export interface LeagueCtx {
  leagueId: string;
  role: Role;
  status: LeagueStatus;
}
type LeagueRequest = AuthedRequest & { league?: LeagueCtx };

export const League = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): LeagueCtx => ctx.switchToHttp().getRequest<LeagueRequest>().league as LeagueCtx,
);

const RANK: Record<Role, number> = { MEMBER: 0, ADMIN: 1, OWNER: 2 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolves the caller's ACTIVE membership for :leagueId. Non-members get 404 (not 403) so league ids
 * cannot be probed. Role checks live here, never in controller bodies.
 */
@Injectable()
export class LeagueAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<LeagueRequest & Request>();
    const meta = this.reflector.getAllAndOverride<LeagueAccessMeta | undefined>(LEAGUE_ACCESS, [ctx.getHandler(), ctx.getClass()]) ?? {
      min: 'MEMBER' as Role,
      write: false,
    };
    const leagueId = req.params.leagueId;
    const userId = req.user?.id;
    if (!leagueId || !UUID.test(leagueId) || !userId) throw new NotFoundError('LEAGUE_NOT_FOUND', 'League not found');

    const m = await this.prisma.leagueMembership.findUnique({
      where: { leagueId_userId: { leagueId, userId } },
      include: { league: { select: { status: true } } },
    });
    if (!m || m.leftAt) throw new NotFoundError('LEAGUE_NOT_FOUND', 'League not found');
    if (RANK[m.role] < RANK[meta.min]) throw new ForbiddenError('INSUFFICIENT_ROLE', `Requires ${meta.min.toLowerCase()} access`);
    if (meta.write && m.league.status === 'ARCHIVED') throw new ConflictError('LEAGUE_ARCHIVED', 'This league is archived and read-only');
    req.league = { leagueId, role: m.role, status: m.league.status };
    return true;
  }
}

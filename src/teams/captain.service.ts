import { Injectable } from '@nestjs/common';
import { ConflictError, NotFoundError } from '../domain/errors';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CaptainService {
  constructor(private readonly prisma: PrismaService) {}

  /** Sets (or changes) this gameweek's captain. Same lock protocol as transfers, so it can't slip past a lock. */
  async set(leagueId: string, userId: string, playerId: string) {
    const team0 = await this.prisma.fantasyTeam.findUnique({ where: { leagueId_ownerId: { leagueId, ownerId: userId } }, select: { id: true } });
    if (!team0) throw new NotFoundError('TEAM_NOT_FOUND', 'Create your team first');
    return this.prisma.$transaction(async (tx) => {
      const open = await tx.gameweek.findFirst({ where: { leagueId, status: 'OPEN' }, select: { id: true } });
      if (!open) throw new ConflictError('NO_OPEN_GAMEWEEK', 'There is no open gameweek');
      await tx.$queryRaw`SELECT id FROM "Gameweek" WHERE id = ${open.id}::uuid FOR SHARE`;
      const gw = await tx.gameweek.findUniqueOrThrow({ where: { id: open.id } });
      if (gw.status !== 'OPEN' || gw.marketLocked) throw new ConflictError('MARKET_LOCKED', 'The gameweek is locked');
      if (new Date() >= gw.transferDeadline) throw new ConflictError('DEADLINE_PASSED', 'The deadline has passed');
      const slot = await tx.fantasySquadSlot.findUnique({ where: { teamId_playerId: { teamId: team0.id, playerId } } });
      if (!slot) throw new ConflictError('CAPTAIN_NOT_IN_SQUAD', 'The captain must be in your squad');
      const row = await tx.captainSelection.upsert({
        where: { teamId_gameweekId: { teamId: team0.id, gameweekId: gw.id } },
        create: { teamId: team0.id, gameweekId: gw.id, playerId },
        update: { playerId },
      });
      return { gameweekId: gw.id, captainPlayerId: row.playerId };
    });
  }
}

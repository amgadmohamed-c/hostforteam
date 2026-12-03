import { Injectable } from '@nestjs/common';
import { Player, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { isUniqueViolation } from '../common/prisma-errors';
import { ConflictError, DomainError, NotFoundError } from '../domain/errors';
import { assertPlayerNumbers, assertPositions } from '../domain/leagues/player-rules';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePlayerDto, ListPlayersQuery, UpdatePlayerDto } from './dto/player.dto';

export const playerView = (p: Player) => ({
  id: p.id,
  leagueId: p.leagueId,
  linkedUserId: p.linkedUserId,
  name: p.name,
  primaryPosition: p.primaryPosition,
  secondaryPosition: p.secondaryPosition,
  ratingCenti: p.ratingCenti,
  priceUnits: p.priceUnits,
  source: p.source,
  eligibility: p.eligibility,
  archived: p.archivedAt !== null,
});

@Injectable()
export class PlayersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(leagueId: string, q: ListPlayersQuery) {
    const limit = q.limit ?? 50;
    const where: Prisma.PlayerWhereInput = {
      leagueId,
      ...(q.includeArchived ? {} : { archivedAt: null }),
      ...(q.position ? { primaryPosition: q.position } : {}),
      ...(q.eligibility ? { eligibility: q.eligibility } : {}),
      ...(q.q ? { name: { contains: q.q.trim(), mode: 'insensitive' as const } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.player.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: limit, skip: ((q.page ?? 1) - 1) * limit }),
      this.prisma.player.count({ where }),
    ]);
    return { items: rows.map(playerView), total, page: q.page ?? 1, limit };
  }

  async get(leagueId: string, playerId: string) {
    const p = await this.prisma.player.findFirst({ where: { id: playerId, leagueId } });
    if (!p) throw new NotFoundError('PLAYER_NOT_FOUND', 'Player not found');
    return playerView(p);
  }

  async create(leagueId: string, actorId: string, dto: CreatePlayerDto) {
    assertPositions(dto.primaryPosition, dto.secondaryPosition);
    assertPlayerNumbers(dto.ratingCenti, dto.priceUnits);
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (dto.linkedUserId) await this.assertActiveMember(tx, leagueId, dto.linkedUserId);
        const p = await tx.player.create({
          data: {
            leagueId,
            name: dto.name.trim(),
            primaryPosition: dto.primaryPosition,
            secondaryPosition: dto.secondaryPosition,
            ratingCenti: dto.ratingCenti,
            priceUnits: dto.priceUnits,
            linkedUserId: dto.linkedUserId,
            source: 'ADMIN_CREATED',
          },
        });
        await this.audit.record(tx, { leagueId, actorId, action: 'player.created', resourceType: 'Player', resourceId: p.id, after: playerView(p) });
        return playerView(p);
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictError('ALREADY_LINKED', 'That user is already linked to a player in this league');
      throw e;
    }
  }

  async update(leagueId: string, actorId: string, playerId: string, dto: UpdatePlayerDto) {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.player.findFirst({ where: { id: playerId, leagueId } });
      if (!cur) throw new NotFoundError('PLAYER_NOT_FOUND', 'Player not found');
      if (cur.archivedAt) throw new ConflictError('PLAYER_ARCHIVED', 'Archived players cannot be edited');
      if (dto.eligibility === 'ARCHIVED') throw new DomainError('USE_ARCHIVE', 'Use the archive endpoint to archive a player', 422);

      const primary = dto.primaryPosition ?? cur.primaryPosition;
      const secondary = dto.secondaryPosition === undefined ? cur.secondaryPosition : dto.secondaryPosition;
      const rating = dto.ratingCenti ?? cur.ratingCenti;
      const price = dto.priceUnits ?? cur.priceUnits;
      assertPositions(primary, secondary);
      assertPlayerNumbers(rating, price);

      const next = await tx.player.update({
        where: { id: playerId },
        data: { name: dto.name?.trim(), primaryPosition: primary, secondaryPosition: secondary, ratingCenti: rating, priceUnits: price, eligibility: dto.eligibility },
      });
      const reason = dto.reason?.trim() || 'ADMIN_EDIT';
      if (primary !== cur.primaryPosition || secondary !== cur.secondaryPosition) {
        await tx.playerPositionHistory.create({
          data: { playerId, oldPrimary: cur.primaryPosition, newPrimary: primary, oldSecondary: cur.secondaryPosition, newSecondary: secondary, changedById: actorId },
        });
      }
      if (price !== cur.priceUnits) {
        await tx.playerPriceHistory.create({ data: { playerId, oldPriceUnits: cur.priceUnits, newPriceUnits: price, reason, changedById: actorId } });
      }
      if (rating !== cur.ratingCenti) {
        await tx.playerRatingHistory.create({ data: { playerId, oldRatingCenti: cur.ratingCenti, newRatingCenti: rating, reason, changedById: actorId } });
      }
      await this.audit.record(tx, { leagueId, actorId, action: 'player.updated', resourceType: 'Player', resourceId: playerId, before: playerView(cur), after: playerView(next) });
      return playerView(next);
    });
  }

  /** Soft-delete: squads, points and history keep referencing the row. */
  async archive(leagueId: string, actorId: string, playerId: string) {
    return this.prisma.$transaction(async (tx) => {
      const cur = await tx.player.findFirst({ where: { id: playerId, leagueId } });
      if (!cur) throw new NotFoundError('PLAYER_NOT_FOUND', 'Player not found');
      if (cur.archivedAt) return playerView(cur);
      const next = await tx.player.update({ where: { id: playerId }, data: { archivedAt: new Date(), eligibility: 'ARCHIVED' } });
      await this.audit.record(tx, { leagueId, actorId, action: 'player.archived', resourceType: 'Player', resourceId: playerId, before: playerView(cur), after: playerView(next) });
      return playerView(next);
    });
  }

  private async assertActiveMember(tx: Prisma.TransactionClient, leagueId: string, userId: string) {
    const m = await tx.leagueMembership.findUnique({ where: { leagueId_userId: { leagueId, userId } } });
    if (!m || m.leftAt) throw new DomainError('NOT_A_MEMBER', 'The linked user must be an active member of this league', 422);
  }
}

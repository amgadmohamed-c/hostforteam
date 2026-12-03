import { Injectable } from '@nestjs/common';
import { Gameweek } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { isUniqueViolation, lockLeague } from '../common/prisma-errors';
import { ConflictError, DomainError, NotFoundError } from '../domain/errors';
import { CardsService } from '../cards/cards.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateGameweekDto } from './dto/gameweek.dto';

export const gameweekView = (g: Gameweek) => ({
  id: g.id,
  number: g.number,
  status: g.status,
  startsAt: g.startsAt,
  endsAt: g.endsAt,
  transferDeadline: g.transferDeadline,
  marketLocked: g.marketLocked,
  lockedAt: g.lockedAt,
  ruleVersionId: g.ruleVersionId,
});

@Injectable()
export class GameweeksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cards: CardsService,
  ) {}

  async create(leagueId: string, actorId: string, dto: CreateGameweekDto) {
    if (!(dto.startsAt < dto.endsAt)) throw new DomainError('INVALID_DATES', 'startsAt must be before endsAt', 422);
    if (dto.transferDeadline > dto.endsAt) throw new DomainError('INVALID_DATES', 'transferDeadline must not be after endsAt', 422);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockLeague(tx, leagueId); // serialises numbering
        const league = await tx.league.findUniqueOrThrow({ where: { id: leagueId } });
        if (league.status !== 'ACTIVE') throw new ConflictError('LEAGUE_NOT_ACTIVE', 'Activate the league before creating gameweeks');
        // Freeze the CURRENT rule version: later rule changes never touch this gameweek.
        const rv = await tx.ruleConfigurationVersion.findFirst({ where: { leagueId }, orderBy: { version: 'desc' } });
        if (!rv) throw new ConflictError('NO_RULE_VERSION', 'Publish a rule version first');
        const last = await tx.gameweek.findFirst({ where: { leagueId }, orderBy: { number: 'desc' } });
        const gw = await tx.gameweek.create({
          data: { leagueId, number: (last?.number ?? 0) + 1, startsAt: dto.startsAt, endsAt: dto.endsAt, transferDeadline: dto.transferDeadline, ruleVersionId: rv.id },
        });
        await this.audit.record(tx, { leagueId, actorId, action: 'gameweek.created', resourceType: 'Gameweek', resourceId: gw.id, after: gameweekView(gw) });
        return gameweekView(gw);
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictError('GAMEWEEK_EXISTS', 'Gameweek number already exists; retry');
      throw e;
    }
  }

  async list(leagueId: string) {
    return (await this.prisma.gameweek.findMany({ where: { leagueId }, orderBy: { number: 'asc' } })).map(gameweekView);
  }

  async get(leagueId: string, id: string) {
    const g = await this.prisma.gameweek.findFirst({ where: { id, leagueId } });
    if (!g) throw new NotFoundError('GAMEWEEK_NOT_FOUND', 'Gameweek not found');
    return gameweekView(g);
  }

  /** UPCOMING -> OPEN. At most one OPEN gameweek per league: transfers always target it. */
  async open(leagueId: string, actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockLeague(tx, leagueId);
      const g = await tx.gameweek.findFirst({ where: { id, leagueId } });
      if (!g) throw new NotFoundError('GAMEWEEK_NOT_FOUND', 'Gameweek not found');
      if (g.status !== 'UPCOMING') throw new ConflictError('INVALID_GAMEWEEK_STATE', `Gameweek is ${g.status}`);
      const open = await tx.gameweek.findFirst({ where: { leagueId, status: 'OPEN' } });
      if (open) throw new ConflictError('GAMEWEEK_ALREADY_OPEN', `Gameweek ${open.number} is still open; lock it first`);
      const next = await tx.gameweek.update({ where: { id }, data: { status: 'OPEN' } });
      await this.audit.record(tx, { leagueId, actorId, action: 'gameweek.opened', resourceType: 'Gameweek', resourceId: id });
      return gameweekView(next);
    });
  }

  /**
   * OPEN -> LOCKED and freeze every squad into GameweekSquadSnapshot (scoring reads only this).
   * FOR UPDATE on the gameweek row waits for in-flight transfers (they hold FOR SHARE) and blocks new
   * ones, so a transfer is either fully before the snapshot or rejected after it.
   */
  async lock(leagueId: string, actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Gameweek" WHERE id = ${id}::uuid AND "leagueId" = ${leagueId}::uuid FOR UPDATE`;
      if (rows.length === 0) throw new NotFoundError('GAMEWEEK_NOT_FOUND', 'Gameweek not found');
      const g = await tx.gameweek.findUniqueOrThrow({ where: { id } }); // re-read AFTER the lock
      if (g.status !== 'OPEN') throw new ConflictError('INVALID_GAMEWEEK_STATE', `Gameweek is ${g.status}`);
      const now = new Date();
      const next = await tx.gameweek.update({ where: { id }, data: { status: 'LOCKED', marketLocked: true, lockedAt: now } });
      const slots = await tx.fantasySquadSlot.findMany({ where: { team: { leagueId } } });
      if (slots.length) {
        await tx.gameweekSquadSnapshot.createMany({
          data: slots.map((s) => ({ teamId: s.teamId, gameweekId: id, playerId: s.playerId, slot: s.slot, assignedPosition: s.assignedPosition })),
        });
      }
      // snapshot first (scoring uses the Free Hit squad), then put Free Hit teams back to their real squad
      const restored = await this.cards.restoreFreeHitSquads(tx, leagueId, id, g.number, actorId);
      await this.audit.record(tx, { leagueId, actorId, action: 'gameweek.locked', resourceType: 'Gameweek', resourceId: id, after: { snapshotRows: slots.length, freeHitRestored: restored } });
      return gameweekView(next);
    });
  }
}

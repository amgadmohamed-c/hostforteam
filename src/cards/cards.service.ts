import { Injectable } from '@nestjs/common';
import { CardType, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { assertCardActivatable } from '../domain/cards/activation';
import { ConflictError, NotFoundError } from '../domain/errors';
import { RuleConfig } from '../domain/rules/schema';
import { PrismaService } from '../prisma/prisma.service';

const ALL_TYPES: CardType[] = ['TRIPLE_CAPTAIN', 'WILDCARD', 'FREE_HIT', 'BENCH_BOOST'];
const NAMES: Record<CardType, string> = { TRIPLE_CAPTAIN: 'Triple Captain', WILDCARD: 'Wildcard', FREE_HIT: 'Free Hit', BENCH_BOOST: 'Bench Boost' };

@Injectable()
export class CardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Idempotent: card definitions are global rows, created on first use. */
  async ensureDefinitions(tx: Prisma.TransactionClient) {
    await tx.fantasyCardDefinition.createMany({ data: ALL_TYPES.map((type) => ({ type, name: NAMES[type], config: {} })), skipDuplicates: true });
    return tx.fantasyCardDefinition.findMany();
  }

  /** One of each ENABLED card per new team (called inside team creation). */
  async grantSeasonCards(tx: Prisma.TransactionClient, teamId: string, rules: RuleConfig): Promise<void> {
    const defs = await this.ensureDefinitions(tx);
    const data = defs.filter((d) => rules.cards.enabled[d.type]).map((d) => ({ teamId, definitionId: d.id, source: 'SEASON_GRANT' as const }));
    if (data.length) await tx.fantasyCardInventory.createMany({ data });
  }

  async adminGrant(leagueId: string, actorId: string, teamId: string, type: CardType) {
    return this.prisma.$transaction(async (tx) => {
      const team = await tx.fantasyTeam.findFirst({ where: { id: teamId, leagueId } });
      if (!team) throw new NotFoundError('TEAM_NOT_FOUND', 'Team not found in this league');
      const defs = await this.ensureDefinitions(tx);
      const def = defs.find((d) => d.type === type)!;
      const item = await tx.fantasyCardInventory.create({ data: { teamId, definitionId: def.id, source: 'ADMIN_GRANT', grantedById: actorId } });
      await this.audit.record(tx, { leagueId, actorId, action: 'card.granted', resourceType: 'FantasyCardInventory', resourceId: item.id, after: { teamId, type } });
      return { inventoryId: item.id, type };
    });
  }

  async mine(leagueId: string, userId: string) {
    const team = await this.prisma.fantasyTeam.findUnique({ where: { leagueId_ownerId: { leagueId, ownerId: userId } } });
    if (!team) throw new NotFoundError('TEAM_NOT_FOUND', 'You have no team in this league yet');
    const [items, open] = await Promise.all([
      this.prisma.fantasyCardInventory.findMany({ where: { teamId: team.id }, include: { definition: true, usage: true }, orderBy: { grantedAt: 'asc' } }),
      this.prisma.gameweek.findFirst({ where: { leagueId, status: 'OPEN' }, select: { id: true } }),
    ]);
    return items.map((i) => ({
      inventoryId: i.id,
      type: i.definition.type,
      source: i.source,
      available: i.consumedAt === null,
      usedInGameweekId: i.usage?.gameweekId ?? null,
      activeNow: !!open && i.usage?.gameweekId === open.id,
      usageId: i.usage?.id ?? null,
    }));
  }

  /** Same lock protocol as transfers: team row FOR UPDATE, gameweek FOR SHARE, re-read committed state. */
  async activate(leagueId: string, userId: string, type: CardType, idempotencyKey: string) {
    const team0 = await this.prisma.fantasyTeam.findUnique({ where: { leagueId_ownerId: { leagueId, ownerId: userId } }, select: { id: true } });
    if (!team0) throw new NotFoundError('TEAM_NOT_FOUND', 'Create your team first');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "FantasyTeam" WHERE id = ${team0.id}::uuid FOR UPDATE`;

      const prior = await tx.fantasyCardUsage.findUnique({
        where: { teamId_idempotencyKey: { teamId: team0.id, idempotencyKey } },
        include: { inventory: { include: { definition: true } } },
      });
      if (prior) {
        if (prior.inventory.definition.type !== type) throw new ConflictError('IDEMPOTENCY_MISMATCH', 'This idempotencyKey was already used for a different card');
        return { usageId: prior.id, type, gameweekId: prior.gameweekId, replayed: true };
      }

      const open = await tx.gameweek.findFirst({ where: { leagueId, status: 'OPEN' }, select: { id: true } });
      if (!open) throw new ConflictError('NO_OPEN_GAMEWEEK', 'There is no open gameweek');
      await tx.$queryRaw`SELECT id FROM "Gameweek" WHERE id = ${open.id}::uuid FOR SHARE`;
      const gw = await tx.gameweek.findUniqueOrThrow({ where: { id: open.id }, include: { ruleVersion: true } });
      if (gw.status !== 'OPEN' || gw.marketLocked) throw new ConflictError('MARKET_LOCKED', 'The gameweek is locked');
      if (new Date() >= gw.transferDeadline) throw new ConflictError('DEADLINE_PASSED', 'The deadline has passed');
      const rules = gw.ruleVersion.resolved as unknown as RuleConfig;

      const used = await tx.fantasyCardUsage.findMany({ where: { teamId: team0.id, gameweekId: gw.id }, include: { inventory: { include: { definition: true } } } });
      assertCardActivatable(type, used.map((u) => u.inventory.definition.type), rules);

      if (type === 'FREE_HIT') {
        const prev = await tx.gameweekSquadSnapshot.findFirst({ where: { teamId: team0.id, gameweek: { leagueId, number: { lt: gw.number } } }, select: { id: true } });
        if (!prev) throw new ConflictError('FREE_HIT_UNAVAILABLE', 'Free Hit needs a squad from a previous gameweek to restore');
        const made = await tx.transfer.count({ where: { teamId: team0.id, gameweekId: gw.id } });
        if (made > 0) throw new ConflictError('FREE_HIT_AFTER_TRANSFERS', 'Activate Free Hit before making any transfers this gameweek');
      }
      if (type === 'TRIPLE_CAPTAIN') {
        const cap = await tx.captainSelection.findUnique({ where: { teamId_gameweekId: { teamId: team0.id, gameweekId: gw.id } } });
        if (!cap) throw new ConflictError('CAPTAIN_REQUIRED', 'Choose a captain for this gameweek before activating Triple Captain');
      }

      const item = await tx.fantasyCardInventory.findFirst({ where: { teamId: team0.id, consumedAt: null, definition: { type } }, orderBy: { grantedAt: 'asc' } });
      if (!item) throw new ConflictError('NO_CARD_AVAILABLE', `You have no ${type} card left`);
      const claimed = await tx.fantasyCardInventory.updateMany({ where: { id: item.id, consumedAt: null }, data: { consumedAt: new Date() } });
      if (claimed.count !== 1) throw new ConflictError('NO_CARD_AVAILABLE', `You have no ${type} card left`);
      const usage = await tx.fantasyCardUsage.create({ data: { inventoryId: item.id, teamId: team0.id, gameweekId: gw.id, idempotencyKey } });
      await this.audit.record(tx, { leagueId, actorId: userId, action: 'card.activated', resourceType: 'FantasyCardUsage', resourceId: usage.id, after: { type, gameweekId: gw.id } });
      return { usageId: usage.id, type, gameweekId: gw.id, replayed: false };
    });
  }

  /** Cancelling returns the card. Wildcard/Free Hit can't be cancelled once the unlimited window has been used. */
  async cancel(leagueId: string, userId: string, usageId: string) {
    const team = await this.prisma.fantasyTeam.findUnique({ where: { leagueId_ownerId: { leagueId, ownerId: userId } }, select: { id: true } });
    if (!team) throw new NotFoundError('TEAM_NOT_FOUND', 'Create your team first');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "FantasyTeam" WHERE id = ${team.id}::uuid FOR UPDATE`;
      const usage = await tx.fantasyCardUsage.findFirst({ where: { id: usageId, teamId: team.id }, include: { inventory: { include: { definition: true } } } });
      if (!usage) throw new NotFoundError('CARD_USAGE_NOT_FOUND', 'Card activation not found');
      await tx.$queryRaw`SELECT id FROM "Gameweek" WHERE id = ${usage.gameweekId}::uuid FOR SHARE`;
      const gw = await tx.gameweek.findUniqueOrThrow({ where: { id: usage.gameweekId } });
      if (gw.status !== 'OPEN' || gw.marketLocked || new Date() >= gw.transferDeadline) throw new ConflictError('MARKET_LOCKED', 'Cards can only be cancelled before the deadline');
      const type = usage.inventory.definition.type;
      if (type === 'WILDCARD' || type === 'FREE_HIT') {
        const after = await tx.transfer.count({ where: { teamId: team.id, gameweekId: gw.id, createdAt: { gte: usage.activatedAt } } });
        if (after > 0) throw new ConflictError('CARD_IN_USE', `${type} can't be cancelled after transfers were made with it`);
      }
      await tx.fantasyCardUsage.delete({ where: { id: usage.id } });
      await tx.fantasyCardInventory.update({ where: { id: usage.inventoryId }, data: { consumedAt: null } });
      await this.audit.record(tx, { leagueId, actorId: userId, action: 'card.cancelled', resourceType: 'FantasyCardUsage', resourceId: usageId, after: { type } });
      return { usageId, type, cancelled: true };
    });
  }

  /**
   * Called by gameweek lock AFTER the scoring snapshot is written (so scoring sees the Free Hit squad).
   * Puts each Free Hit team back to its previous locked squad and its pre-gameweek budget.
   * Safe because Free Hit can only be activated before any transfer this gameweek: the live squad
   * at activation equals the previous gameweek's snapshot, and the first ledger row records the budget.
   */
  async restoreFreeHitSquads(tx: Prisma.TransactionClient, leagueId: string, gameweekId: string, gameweekNumber: number, actorId: string): Promise<number> {
    const usages = await tx.fantasyCardUsage.findMany({ where: { gameweekId, inventory: { definition: { type: 'FREE_HIT' } } }, select: { teamId: true } });
    for (const { teamId } of usages) {
      const prevGw = await tx.gameweek.findFirst({ where: { leagueId, number: { lt: gameweekNumber }, squadSnapshots: { some: { teamId } } }, orderBy: { number: 'desc' }, select: { id: true } });
      if (!prevGw) continue; // activation guarantees one exists; defensive
      const snap = await tx.gameweekSquadSnapshot.findMany({ where: { teamId, gameweekId: prevGw.id } });
      const first = await tx.transfer.findFirst({ where: { teamId, gameweekId }, orderBy: { createdAt: 'asc' } });
      const team = await tx.fantasyTeam.findUniqueOrThrow({ where: { id: teamId } });
      await tx.fantasySquadSlot.deleteMany({ where: { teamId } });
      await tx.fantasySquadSlot.createMany({ data: snap.map((s) => ({ teamId, playerId: s.playerId, slot: s.slot, assignedPosition: s.assignedPosition })) });
      const budget = first ? first.budgetBeforeUnits : team.budgetUnits;
      await tx.fantasyTeam.update({ where: { id: teamId }, data: { budgetUnits: budget, version: { increment: 1 } } });
      await this.audit.record(tx, { leagueId, actorId, action: 'card.free_hit_restored', resourceType: 'FantasyTeam', resourceId: teamId, before: { budgetUnits: team.budgetUnits }, after: { budgetUnits: budget, squadPlayers: snap.length } });
    }
    return usages.length;
  }
}

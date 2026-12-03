import { Injectable } from '@nestjs/common';
import { Prisma, Transfer } from '@prisma/client';
import { isUniqueViolation } from '../common/prisma-errors';
import { ConflictError, DomainError, NotFoundError } from '../domain/errors';
import { grantsUnlimitedTransfers } from '../domain/cards/activation';
import { applyTransfer } from '../domain/transfers/apply-transfer';
import { computeTransfer } from '../domain/transfers/transfer-policy';
import { RuleConfig } from '../domain/rules/schema';
import { SquadMember } from '../domain/squad/validate-squad';
import { PrismaService } from '../prisma/prisma.service';
import { TransferDto } from './dto/team.dto';

export const transferView = (t: Transfer) => ({
  id: t.id,
  gameweekId: t.gameweekId,
  playerInId: t.playerInId,
  playerOutId: t.playerOutId,
  priceInUnits: t.priceInUnits,
  priceOutUnits: t.priceOutUnits,
  budgetBeforeUnits: t.budgetBeforeUnits,
  budgetAfterUnits: t.budgetAfterUnits,
  budgetDeltaUnits: t.budgetDeltaUnits,
  consumesTransfer: t.consumesTransfer,
  isFree: t.isFree,
  penaltyPoints: t.penaltyPoints,
  createdAt: t.createdAt,
});

@Injectable()
export class TransfersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One atomic unit: lock team row -> share-lock gameweek -> re-read everything inside the tx ->
   * validate -> write ledger row + squad + budget. Retrying the same idempotencyKey returns the original result.
   */
  async execute(leagueId: string, userId: string, dto: TransferDto): Promise<{ transfer: ReturnType<typeof transferView>; replayed: boolean }> {
    if (!dto.playerInId && !dto.playerOutId) throw new DomainError('INVALID_TRANSFER', 'Provide playerInId, playerOutId, or both', 422);
    const team0 = await this.prisma.fantasyTeam.findUnique({ where: { leagueId_ownerId: { leagueId, ownerId: userId } }, select: { id: true } });
    if (!team0) throw new NotFoundError('TEAM_NOT_FOUND', 'Create your team first');

    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "FantasyTeam" WHERE id = ${team0.id}::uuid FOR UPDATE`;

        // Idempotent replay (checked after the team lock, so concurrent duplicates serialise here).
        const prior = await tx.transfer.findUnique({ where: { teamId_idempotencyKey: { teamId: team0.id, idempotencyKey: dto.idempotencyKey } } });
        if (prior) {
          if (prior.playerInId !== (dto.playerInId ?? null) || prior.playerOutId !== (dto.playerOutId ?? null)) {
            throw new ConflictError('IDEMPOTENCY_MISMATCH', 'This idempotencyKey was already used for a different transfer');
          }
          return { transfer: transferView(prior), replayed: true };
        }

        const open = await tx.gameweek.findFirst({ where: { leagueId, status: 'OPEN' }, select: { id: true } });
        if (!open) throw new ConflictError('NO_OPEN_GAMEWEEK', 'There is no open gameweek to make transfers in');
        await tx.$queryRaw`SELECT id FROM "Gameweek" WHERE id = ${open.id}::uuid FOR SHARE`; // blocks lock() until we commit
        const gw = await tx.gameweek.findUniqueOrThrow({ where: { id: open.id }, include: { ruleVersion: true } }); // committed state AFTER the lock
        if (gw.status !== 'OPEN' || gw.marketLocked) throw new ConflictError('MARKET_LOCKED', 'The transfer market is locked');
        if (new Date() >= gw.transferDeadline) throw new ConflictError('DEADLINE_PASSED', 'The transfer deadline has passed');

        const rules = gw.ruleVersion.resolved as unknown as RuleConfig;
        const team = await tx.fantasyTeam.findUniqueOrThrow({ where: { id: team0.id }, include: { slots: { include: { player: true } } } });

        const [pIn, pOut] = await Promise.all([
          dto.playerInId ? tx.player.findFirst({ where: { id: dto.playerInId, leagueId } }) : null,
          dto.playerOutId ? tx.player.findFirst({ where: { id: dto.playerOutId, leagueId } }) : null,
        ]);
        if (dto.playerInId && !pIn) throw new NotFoundError('PLAYER_NOT_FOUND', 'Player to buy not found in this league');
        if (dto.playerOutId && !pOut) throw new NotFoundError('PLAYER_NOT_FOUND', 'Player to sell not found in this league');

        const current: SquadMember[] = team.slots.map((s) => ({
          playerId: s.playerId,
          slot: s.slot,
          assignedPosition: s.assignedPosition,
          primaryPosition: s.player.primaryPosition,
          secondaryPosition: s.player.secondaryPosition,
          eligible: true, // already-owned players stay sellable even if they became ineligible
        }));
        const next = applyTransfer(
          current,
          {
            playerOutId: dto.playerOutId,
            playerIn: pIn
              ? { playerId: pIn.id, primaryPosition: pIn.primaryPosition, secondaryPosition: pIn.secondaryPosition, eligible: pIn.eligibility === 'ELIGIBLE' && !pIn.archivedAt }
              : undefined,
            slot: dto.slot,
            assignedPosition: dto.assignedPosition,
          },
          rules,
        );

        // "Initial build" = nobody in this league has hit a lock yet: unlimited, free, not counted.
        const everLocked = (await tx.gameweek.count({ where: { leagueId, lockedAt: { not: null } } })) > 0;
        const cards = await tx.fantasyCardUsage.findMany({ where: { teamId: team.id, gameweekId: gw.id }, include: { inventory: { include: { definition: true } } } });
        const cardUnlimited = grantsUnlimitedTransfers(cards.map((c) => c.inventory.definition.type));
        const consumed = await tx.transfer.count({ where: { teamId: team.id, gameweekId: gw.id, consumesTransfer: true } });
        const result = computeTransfer({
          budgetUnits: team.budgetUnits,
          playerInPriceUnits: pIn?.priceUnits ?? null,
          playerOutPriceUnits: pOut?.priceUnits ?? null, // CURRENT_MARKET_PRICE sell policy
          transfersAlreadyConsumed: consumed,
          freeTransfers: rules.transfers.freeTransfersPerGameweek,
          extraTransferPenaltyPoints: rules.transfers.extraTransferPenaltyPoints,
          unlimited: !everLocked || cardUnlimited, // initial build, Wildcard or Free Hit
        });

        // persist the new squad: remove the sold slot, add the bought one (assignment came from applyTransfer)
        // a sold captain must not linger as this gameweek's captain
        if (pOut) await tx.captainSelection.deleteMany({ where: { teamId: team.id, gameweekId: gw.id, playerId: pOut.id } });
        if (pOut) await tx.fantasySquadSlot.delete({ where: { teamId_playerId: { teamId: team.id, playerId: pOut.id } } });
        if (pIn) {
          const placed = next.find((m) => m.playerId === pIn.id)!;
          await tx.fantasySquadSlot.create({ data: { teamId: team.id, playerId: pIn.id, slot: placed.slot, assignedPosition: placed.assignedPosition } });
        }
        const bumped = await tx.fantasyTeam.updateMany({
          where: { id: team.id, version: team.version },
          data: { budgetUnits: result.budgetAfterUnits, version: { increment: 1 } },
        });
        if (bumped.count !== 1) throw new ConflictError('CONCURRENT_MODIFICATION', 'Your team changed; retry');

        const row = await tx.transfer.create({
          data: {
            teamId: team.id,
            gameweekId: gw.id,
            playerInId: pIn?.id,
            playerOutId: pOut?.id,
            priceInUnits: pIn?.priceUnits,
            priceOutUnits: pOut?.priceUnits,
            budgetBeforeUnits: result.budgetBeforeUnits,
            budgetAfterUnits: result.budgetAfterUnits,
            budgetDeltaUnits: result.budgetDeltaUnits,
            consumesTransfer: result.consumesTransfer,
            isFree: result.isFree,
            penaltyPoints: result.penaltyPoints,
            ruleVersionId: gw.ruleVersionId,
            idempotencyKey: dto.idempotencyKey,
            actorId: userId,
          },
        });
        return { transfer: transferView(row), replayed: false };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictError('CONCURRENT_MODIFICATION', 'Conflicting change; retry with the same idempotencyKey');
      throw e;
    }
  }

  async history(leagueId: string, userId: string) {
    const team = await this.prisma.fantasyTeam.findUnique({ where: { leagueId_ownerId: { leagueId, ownerId: userId } }, select: { id: true } });
    if (!team) throw new NotFoundError('TEAM_NOT_FOUND', 'You have no team in this league yet');
    const rows = await this.prisma.transfer.findMany({ where: { teamId: team.id }, orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map(transferView);
  }
}

export type { Prisma };

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { Role, isAdminRole } from '../domain/leagues/membership-policy';
import { ConflictError, DomainError, NotFoundError } from '../domain/errors';
import { PriceProposal, proposePriceChange } from '../domain/market/price-adjustment';
import { RuleConfig } from '../domain/rules/schema';
import { PrismaService } from '../prisma/prisma.service';
import { PreviewMarketDto } from './dto/market.dto';

interface StoredProposal extends PriceProposal {
  playerId: string;
  name: string;
}
interface StoredParams {
  ruleVersionId: string;
  periodStart: string;
  periodEnd: string;
  proposals: StoredProposal[];
}
const DAY = 86_400_000;
const json = (v: unknown) => v as Prisma.InputJsonValue;

@Injectable()
export class MarketService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Computes (but does not apply) the price changes for a period from CURRENT player points of SCORED matches.
   * Re-previewing supersedes older previews; a published period can't be previewed again.
   */
  async preview(leagueId: string, actorId: string, dto: PreviewMarketDto) {
    const now = new Date();
    const periodEnd = dto.periodEnd ?? now;
    if (periodEnd.getTime() > now.getTime() + 60_000) throw new DomainError('INVALID_PERIOD', 'periodEnd cannot be in the future', 422);
    return this.prisma.$transaction(async (tx) => {
      const rv = await tx.ruleConfigurationVersion.findFirst({ where: { leagueId }, orderBy: { version: 'desc' } });
      if (!rv) throw new ConflictError('NO_RULE_VERSION', 'League has no published rules');
      const cfg = (rv.resolved as unknown as RuleConfig).market;
      const lastPublished = await tx.marketUpdate.findFirst({ where: { leagueId, status: 'PUBLISHED' }, orderBy: { periodEnd: 'desc' } });
      const periodStart = dto.periodStart ?? lastPublished?.periodEnd ?? new Date(periodEnd.getTime() - cfg.updateIntervalDays * DAY);
      if (!(periodStart < periodEnd)) throw new DomainError('INVALID_PERIOD', 'periodStart must be before periodEnd', 422);
      if (lastPublished && periodStart < lastPublished.periodEnd) {
        throw new ConflictError('PERIOD_OVERLAP', 'This period overlaps an already published market update', { publishedPeriodEnd: lastPublished.periodEnd });
      }
      const dup = await tx.marketUpdate.findUnique({ where: { leagueId_periodEnd: { leagueId, periodEnd } } });
      if (dup?.status === 'PUBLISHED') throw new ConflictError('ALREADY_PUBLISHED', 'A market update for this period is already published');

      const agg = await tx.playerPoints.groupBy({
        by: ['playerId'],
        where: { isCurrent: true, match: { leagueId, status: 'SCORED', scheduledAt: { gte: periodStart, lt: periodEnd } } },
        _sum: { baseCentipoints: true },
        _count: { _all: true },
      });
      const players = await tx.player.findMany({ where: { leagueId, archivedAt: null, id: { in: agg.map((a) => a.playerId) } } });
      const byId = new Map(players.map((p) => [p.id, p]));
      const proposals: StoredProposal[] = [];
      for (const a of agg) {
        const p = byId.get(a.playerId);
        if (!p) continue;
        const prop = proposePriceChange(p.priceUnits, a._sum.baseCentipoints ?? 0, a._count._all, cfg);
        if (prop) proposals.push({ ...prop, playerId: p.id, name: p.name });
      }
      proposals.sort((x, y) => x.name.localeCompare(y.name));

      const params: StoredParams = { ruleVersionId: rv.id, periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString(), proposals };
      const row = dup
        ? await tx.marketUpdate.update({ where: { id: dup.id }, data: { periodStart, params: json(params), status: 'PREVIEW', createdById: actorId } })
        : await tx.marketUpdate.create({ data: { leagueId, periodStart, periodEnd, params: json(params), status: 'PREVIEW', createdById: actorId } });
      await tx.marketUpdate.updateMany({ where: { leagueId, status: 'PREVIEW', id: { not: row.id } }, data: { status: 'SUPERSEDED' } });
      await this.audit.record(tx, { leagueId, actorId, action: 'market.previewed', resourceType: 'MarketUpdate', resourceId: row.id, after: { changes: proposals.length } });
      return this.view(row.id, row.status, row.periodStart, row.periodEnd, row.publishedAt, params);
    });
  }

  /**
   * Applies a previewed update. Refused while a gameweek is OPEN (prices must not move during a transfer window)
   * and if any price changed since the preview (re-preview instead). All-or-nothing.
   */
  async publish(leagueId: string, actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "MarketUpdate" WHERE id = ${id}::uuid AND "leagueId" = ${leagueId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundError('MARKET_UPDATE_NOT_FOUND', 'Market update not found');
      const mu = await tx.marketUpdate.findUniqueOrThrow({ where: { id } });
      if (mu.status !== 'PREVIEW') throw new ConflictError('INVALID_MARKET_STATE', `Market update is ${mu.status}`);
      const open = await tx.gameweek.findFirst({ where: { leagueId, status: 'OPEN' }, select: { number: true } });
      if (open) throw new ConflictError('GAMEWEEK_OPEN', `Gameweek ${open.number} is open; lock it before changing prices`);
      const params = mu.params as unknown as StoredParams;

      const stale: string[] = [];
      for (const p of params.proposals) {
        const done = await tx.player.updateMany({ where: { id: p.playerId, leagueId, priceUnits: p.oldPriceUnits, archivedAt: null }, data: { priceUnits: p.newPriceUnits } });
        if (done.count !== 1) stale.push(p.playerId);
      }
      if (stale.length) throw new ConflictError('STALE_PREVIEW', 'Some prices changed since the preview; run the preview again', { playerIds: stale });

      if (params.proposals.length) {
        await tx.playerPriceHistory.createMany({
          data: params.proposals.map((p) => ({ playerId: p.playerId, marketUpdateId: id, oldPriceUnits: p.oldPriceUnits, newPriceUnits: p.newPriceUnits, reason: `MARKET_${p.direction}`, changedById: actorId })),
        });
      }
      const now = new Date();
      await tx.marketUpdate.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: now } });
      await this.audit.record(tx, { leagueId, actorId, action: 'market.published', resourceType: 'MarketUpdate', resourceId: id, after: { changes: params.proposals.length } });
      return { id, status: 'PUBLISHED' as const, publishedAt: now, changes: params.proposals.length };
    });
  }

  async list(leagueId: string, role: Role) {
    const rows = await this.prisma.marketUpdate.findMany({
      where: { leagueId, ...(isAdminRole(role) ? {} : { status: 'PUBLISHED' }) },
      orderBy: { periodEnd: 'desc' },
      take: 50,
    });
    return rows.map((r) => ({ id: r.id, status: r.status, periodStart: r.periodStart, periodEnd: r.periodEnd, publishedAt: r.publishedAt, changes: (r.params as unknown as StoredParams).proposals.length }));
  }

  async get(leagueId: string, id: string, role: Role) {
    const r = await this.prisma.marketUpdate.findFirst({ where: { id, leagueId } });
    if (!r || (r.status !== 'PUBLISHED' && !isAdminRole(role))) throw new NotFoundError('MARKET_UPDATE_NOT_FOUND', 'Market update not found');
    return this.view(r.id, r.status, r.periodStart, r.periodEnd, r.publishedAt, r.params as unknown as StoredParams);
  }

  async priceHistory(leagueId: string, playerId: string) {
    const p = await this.prisma.player.findFirst({ where: { id: playerId, leagueId }, select: { id: true } });
    if (!p) throw new NotFoundError('PLAYER_NOT_FOUND', 'Player not found');
    const rows = await this.prisma.playerPriceHistory.findMany({ where: { playerId }, orderBy: { createdAt: 'desc' }, take: 100 });
    return rows.map((r) => ({ at: r.createdAt, oldPriceUnits: r.oldPriceUnits, newPriceUnits: r.newPriceUnits, reason: r.reason, marketUpdateId: r.marketUpdateId }));
  }

  private view(id: string, status: string, periodStart: Date, periodEnd: Date, publishedAt: Date | null, params: StoredParams) {
    return { id, status, periodStart, periodEnd, publishedAt, changes: params.proposals.length, proposals: params.proposals };
  }
}

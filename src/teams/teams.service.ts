import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { isUniqueViolation } from '../common/prisma-errors';
import { ConflictError, NotFoundError } from '../domain/errors';
import { RuleConfig } from '../domain/rules/schema';
import { CardsService } from '../cards/cards.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class TeamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cards: CardsService,
  ) {}

  async create(leagueId: string, userId: string, name: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const league = await tx.league.findUniqueOrThrow({ where: { id: leagueId } });
        if (league.status !== 'ACTIVE') throw new ConflictError('LEAGUE_NOT_ACTIVE', 'Teams can be created once the league is active');
        const rv = await tx.ruleConfigurationVersion.findFirst({ where: { leagueId }, orderBy: { version: 'desc' } });
        if (!rv) throw new ConflictError('NO_RULE_VERSION', 'League has no published rules');
        const rules = rv.resolved as unknown as RuleConfig;
        const budget = rules.budget.initialBudgetUnits;
        const team = await tx.fantasyTeam.create({ data: { leagueId, ownerId: userId, name: name.trim(), budgetUnits: budget } });
        await this.cards.grantSeasonCards(tx, team.id, rules);
        await this.audit.record(tx, { leagueId, actorId: userId, action: 'team.created', resourceType: 'FantasyTeam', resourceId: team.id, after: { budgetUnits: budget } });
        return { id: team.id, name: team.name, budgetUnits: team.budgetUnits };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictError('TEAM_EXISTS', 'You already have a team in this league');
      throw e;
    }
  }

  /** Squad contents are private to the owner for now (others' squads are revealed by a later phase after lock). */
  async mine(leagueId: string, userId: string) {
    const team = await this.prisma.fantasyTeam.findUnique({
      where: { leagueId_ownerId: { leagueId, ownerId: userId } },
      include: { slots: { include: { player: true } } },
    });
    if (!team) throw new NotFoundError('TEAM_NOT_FOUND', 'You have no team in this league yet');
    const gw = await this.prisma.gameweek.findFirst({ where: { leagueId, status: 'OPEN' } });
    const used = gw
      ? await this.prisma.transfer.count({ where: { teamId: team.id, gameweekId: gw.id, consumesTransfer: true } })
      : 0;
    return {
      id: team.id,
      name: team.name,
      budgetUnits: team.budgetUnits,
      squad: team.slots.map((s) => ({
        playerId: s.playerId,
        name: s.player.name,
        slot: s.slot,
        assignedPosition: s.assignedPosition,
        priceUnits: s.player.priceUnits,
      })),
      openGameweek: gw ? { id: gw.id, number: gw.number, transferDeadline: gw.transferDeadline, transfersUsed: used } : null,
    };
  }

  async listInLeague(leagueId: string) {
    const teams = await this.prisma.fantasyTeam.findMany({ where: { leagueId }, orderBy: { createdAt: 'asc' } });
    const profiles = await this.prisma.userProfile.findMany({ where: { userId: { in: teams.map((t) => t.ownerId) } } });
    const names = new Map(profiles.map((p) => [p.userId, p.displayName]));
    return teams.map((t) => ({ id: t.id, name: t.name, ownerDisplayName: names.get(t.ownerId) ?? null }));
  }
}

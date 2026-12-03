import { Injectable } from '@nestjs/common';
import { Match, MatchStatus, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ConflictError, DomainError, NotFoundError } from '../domain/errors';
import { isAdminRole, Role } from '../domain/leagues/membership-policy';
import { SideLineup, validateLineups } from '../domain/matches/lineup';
import { RuleConfig } from '../domain/rules/schema';
import { PrismaService } from '../prisma/prisma.service';
import { CompleteMatchDto, CreateMatchDto, SetLineupDto } from './dto/match.dto';

export const matchView = (m: Match) => ({
  id: m.id, gameweekId: m.gameweekId, reservationId: m.reservationId, status: m.status,
  scheduledAt: m.scheduledAt, scoreA: m.scoreA, scoreB: m.scoreB,
});

async function lockMatch(tx: Prisma.TransactionClient, leagueId: string, id: string): Promise<Match> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Match" WHERE id = ${id}::uuid AND "leagueId" = ${leagueId}::uuid FOR UPDATE`;
  if (rows.length === 0) throw new NotFoundError('MATCH_NOT_FOUND', 'Match not found');
  return tx.match.findUniqueOrThrow({ where: { id } }); // re-read after the lock
}
export { lockMatch };

@Injectable()
export class MatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(leagueId: string, actorId: string, dto: CreateMatchDto) {
    return this.prisma.$transaction(async (tx) => {
      const gw = await tx.gameweek.findFirst({ where: { id: dto.gameweekId, leagueId } });
      if (!gw) throw new NotFoundError('GAMEWEEK_NOT_FOUND', 'Gameweek not found');
      if (gw.status === 'SCORING' || gw.status === 'FINALIZED') throw new ConflictError('GAMEWEEK_CLOSED', `Gameweek is ${gw.status}; no new matches`);
      if (dto.reservationId) {
        const r = await tx.reservation.findFirst({ where: { id: dto.reservationId, leagueId, status: { in: ['PUBLISHED', 'CLOSED'] } } });
        if (!r) throw new NotFoundError('RESERVATION_NOT_FOUND', 'Published reservation not found in this league');
      }
      const m = await tx.match.create({
        data: { leagueId, gameweekId: gw.id, reservationId: dto.reservationId, scheduledAt: dto.scheduledAt, teams: { create: [{ side: 'A' }, { side: 'B' }] } },
      });
      await this.audit.record(tx, { leagueId, actorId, action: 'match.created', resourceType: 'Match', resourceId: m.id, after: matchView(m) });
      return matchView(m);
    });
  }

  async list(leagueId: string, gameweekId?: string) {
    const rows = await this.prisma.match.findMany({ where: { leagueId, ...(gameweekId ? { gameweekId } : {}) }, orderBy: { scheduledAt: 'asc' }, take: 200 });
    return rows.map(matchView);
  }

  /** Lineups are admin-only until finalized, so nobody can game fantasy picks from a draft lineup. */
  async get(leagueId: string, id: string, role: Role) {
    const m = await this.prisma.match.findFirst({ where: { id, leagueId }, include: { teams: true, lineups: { include: { player: { select: { name: true } } } } } });
    if (!m) throw new NotFoundError('MATCH_NOT_FOUND', 'Match not found');
    const showLineups = m.status !== 'SCHEDULED' || isAdminRole(role);
    const side = (matchTeamId: string) => m.lineups.filter((l) => l.matchTeamId === matchTeamId).map((l) => ({ playerId: l.playerId, name: l.player.name, role: l.role }));
    return {
      ...matchView(m),
      lineups: showLineups ? Object.fromEntries(m.teams.map((t) => [t.side, side(t.id)])) : null,
    };
  }

  async setLineup(leagueId: string, actorId: string, id: string, dto: SetLineupDto) {
    return this.prisma.$transaction(async (tx) => {
      const m = await lockMatch(tx, leagueId, id);
      if (m.status !== 'SCHEDULED') throw new ConflictError('LINEUP_LOCKED', `Lineup can only be edited while SCHEDULED (match is ${m.status})`);
      const gw = await tx.gameweek.findUniqueOrThrow({ where: { id: m.gameweekId }, include: { ruleVersion: true } });
      const rules = gw.ruleVersion.resolved as unknown as RuleConfig;
      const a: SideLineup = { starters: dto.sideA.starters, substitute: dto.sideA.substitute };
      const b: SideLineup = { starters: dto.sideB.starters, substitute: dto.sideB.substitute };
      validateLineups(a, b, { startersCount: rules.formation.startersCount, maxSubstitutes: rules.formation.maxSubstitutes });

      const all = [...a.starters, ...(a.substitute ? [a.substitute] : []), ...b.starters, ...(b.substitute ? [b.substitute] : [])];
      const found = await tx.player.findMany({ where: { id: { in: all }, leagueId, archivedAt: null, eligibility: 'ELIGIBLE' }, select: { id: true } });
      if (found.length !== all.length) {
        const ok = new Set(found.map((p) => p.id));
        throw new DomainError('PLAYER_NOT_AVAILABLE', 'Some players do not exist in this league or are not eligible', 422, { playerIds: all.filter((x) => !ok.has(x)) });
      }
      const teams = await tx.matchTeam.findMany({ where: { matchId: id } });
      const teamId = (s: 'A' | 'B') => teams.find((t) => t.side === s)!.id;
      await tx.matchLineup.deleteMany({ where: { matchId: id } });
      const rows = (side: 'A' | 'B', l: SideLineup) => [
        ...l.starters.map((playerId) => ({ matchId: id, matchTeamId: teamId(side), playerId, role: 'STARTER' as const })),
        ...(l.substitute ? [{ matchId: id, matchTeamId: teamId(side), playerId: l.substitute, role: 'SUBSTITUTE' as const }] : []),
      ];
      await tx.matchLineup.createMany({ data: [...rows('A', a), ...rows('B', b)] });
      await this.audit.record(tx, { leagueId, actorId, action: 'match.lineup_set', resourceType: 'Match', resourceId: id, after: { sideA: dto.sideA, sideB: dto.sideB } });
      return { matchId: id, players: all.length };
    });
  }

  async finalizeLineup(leagueId: string, actorId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const m = await lockMatch(tx, leagueId, id);
      if (m.status !== 'SCHEDULED') throw new ConflictError('INVALID_MATCH_STATE', `Match is ${m.status}`);
      const gw = await tx.gameweek.findUniqueOrThrow({ where: { id: m.gameweekId }, include: { ruleVersion: true } });
      const rules = gw.ruleVersion.resolved as unknown as RuleConfig;
      const rows = await tx.matchLineup.findMany({ where: { matchId: id }, include: { matchTeam: true } });
      const side = (s: 'A' | 'B'): SideLineup => ({
        starters: rows.filter((r) => r.matchTeam.side === s && r.role === 'STARTER').map((r) => r.playerId),
        substitute: rows.find((r) => r.matchTeam.side === s && r.role === 'SUBSTITUTE')?.playerId ?? null,
      });
      validateLineups(side('A'), side('B'), { startersCount: rules.formation.startersCount, maxSubstitutes: rules.formation.maxSubstitutes });
      return this.move(tx, leagueId, actorId, id, ['SCHEDULED'], { status: 'LINEUP_FINALIZED' }, 'match.lineup_finalized');
    });
  }

  start(leagueId: string, actorId: string, id: string) {
    return this.prisma.$transaction((tx) => this.move(tx, leagueId, actorId, id, ['LINEUP_FINALIZED'], { status: 'IN_PROGRESS' }, 'match.started'));
  }
  complete(leagueId: string, actorId: string, id: string, dto: CompleteMatchDto) {
    return this.prisma.$transaction((tx) => this.move(tx, leagueId, actorId, id, ['IN_PROGRESS'], { status: 'COMPLETED', scoreA: dto.scoreA, scoreB: dto.scoreB }, 'match.completed'));
  }
  cancel(leagueId: string, actorId: string, id: string) {
    return this.prisma.$transaction((tx) => this.move(tx, leagueId, actorId, id, ['SCHEDULED', 'LINEUP_FINALIZED', 'IN_PROGRESS', 'COMPLETED'], { status: 'CANCELLED' }, 'match.cancelled'));
  }

  private async move(tx: Prisma.TransactionClient, leagueId: string, actorId: string, id: string, from: MatchStatus[], data: Prisma.MatchUpdateManyMutationInput, action: string) {
    const claimed = await tx.match.updateMany({ where: { id, leagueId, status: { in: from } }, data });
    if (claimed.count !== 1) {
      const cur = await tx.match.findFirst({ where: { id, leagueId }, select: { status: true } });
      if (!cur) throw new NotFoundError('MATCH_NOT_FOUND', 'Match not found');
      throw new ConflictError('INVALID_MATCH_STATE', `Cannot do this while the match is ${cur.status}`);
    }
    await this.audit.record(tx, { leagueId, actorId, action, resourceType: 'Match', resourceId: id, after: data });
    return matchView(await tx.match.findUniqueOrThrow({ where: { id } }));
  }
}

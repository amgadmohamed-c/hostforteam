import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ConflictError, DomainError, NotFoundError } from '../domain/errors';
import { Role, isAdminRole } from '../domain/leagues/membership-policy';
import { RuleConfig } from '../domain/rules/schema';
import { computeTeamScore, PlayerMatchStats, scorePlayer, TeamPlayerInput } from '../domain/scoring/engine';
import { lockMatch } from '../matches/matches.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

const json = (v: unknown) => v as Prisma.InputJsonValue;

@Injectable()
export class ScoringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------------ match
  /**
   * Turns confirmed raw stats into per-player base points for ONE match. Idempotent and re-runnable:
   *  - match row lock => two concurrent runs serialise; the loser sees SCORED and replays.
   *  - every run is a new calculationVersion; older rows flip isCurrent=false but are never edited or deleted.
   * A player is scored at their PRIMARY position (lineups do not record a position).
   */
  async scoreMatch(leagueId: string, actorId: string, matchId: string) {
    return this.prisma.$transaction(async (tx) => {
      const m = await lockMatch(tx, leagueId, matchId);
      if (m.status === 'SCORED') return { matchId, replayed: true as const };
      if (m.status !== 'COMPLETED') throw new ConflictError('INVALID_MATCH_STATE', `Only COMPLETED matches can be scored (match is ${m.status})`);
      const gw = await tx.gameweek.findUniqueOrThrow({ where: { id: m.gameweekId }, include: { ruleVersion: true } });
      if (gw.status === 'FINALIZED') throw new ConflictError('GAMEWEEK_FINALIZED', 'This gameweek is finalized');
      const rules = gw.ruleVersion.resolved as unknown as RuleConfig;

      const lineup = await tx.matchLineup.findMany({ where: { matchId }, include: { player: true } });
      const stats = await tx.matchStatistic.findMany({ where: { matchId, status: 'CONFIRMED' } });
      const byPlayer = new Map(stats.map((s) => [s.playerId, s]));
      const missing = lineup.filter((l) => !byPlayer.has(l.playerId));
      if (lineup.length === 0 || missing.length > 0) {
        throw new DomainError('STATS_MISSING', 'Every player in the lineup needs a confirmed stat line (use zeros for an unused substitute)', 422, {
          missingPlayerIds: missing.map((l) => l.playerId),
        });
      }

      const last = await tx.playerPoints.findFirst({ where: { matchId }, orderBy: { calculationVersion: 'desc' }, select: { calculationVersion: true } });
      const calculationVersion = (last?.calculationVersion ?? 0) + 1;
      await tx.playerPoints.updateMany({ where: { matchId, isCurrent: true }, data: { isCurrent: false } });

      const rows = lineup.map((l) => {
        const s = byPlayer.get(l.playerId)!;
        const input: PlayerMatchStats = {
          minutesPlayed: s.minutesPlayed, started: s.started, goals: s.goals, assists: s.assists, cleanSheet: s.cleanSheet, saves: s.saves,
          penaltiesSaved: s.penaltiesSaved, goalsConceded: s.goalsConceded, defensiveContributions: s.defensiveContributions,
          yellowCards: s.yellowCards, redCards: s.redCards, ownGoals: s.ownGoals,
        };
        const b = scorePlayer(l.player.primaryPosition, input, rules.scoring);
        return {
          matchId, gameweekId: m.gameweekId, playerId: l.playerId, statisticId: s.id, statisticRevision: s.revision,
          ruleVersionId: gw.ruleVersionId, calculationVersion, components: json(b.components), baseCentipoints: b.baseCentipoints, isCurrent: true,
        };
      });
      await tx.playerPoints.createMany({ data: rows });
      await tx.match.update({ where: { id: matchId }, data: { status: 'SCORED' } });
      await this.audit.record(tx, { leagueId, actorId, action: 'match.scored', resourceType: 'Match', resourceId: matchId, after: { calculationVersion, players: rows.length } });
      return { matchId, replayed: false as const, calculationVersion, players: rows.length };
    });
  }

  async matchPoints(leagueId: string, matchId: string) {
    const m = await this.prisma.match.findFirst({ where: { id: matchId, leagueId } });
    if (!m) throw new NotFoundError('MATCH_NOT_FOUND', 'Match not found');
    if (m.status !== 'SCORED') throw new ConflictError('NOT_SCORED_YET', 'Points are published once the match is scored');
    const rows = await this.prisma.playerPoints.findMany({ where: { matchId, isCurrent: true }, include: { player: { select: { name: true } } }, orderBy: { baseCentipoints: 'desc' } });
    return rows.map((r) => ({ playerId: r.playerId, name: r.player.name, baseCentipoints: r.baseCentipoints, components: r.components, calculationVersion: r.calculationVersion }));
  }

  // --------------------------------------------------------------- gameweek
  /**
   * Computes every team's total from the FROZEN squad snapshot (never the live squad), captain, transfer
   * penalties and current player points. Re-runnable until finalized (each run = new calculationVersion).
   */
  async scoreGameweek(leagueId: string, actorId: string, gameweekId: string) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Gameweek" WHERE id = ${gameweekId}::uuid AND "leagueId" = ${leagueId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundError('GAMEWEEK_NOT_FOUND', 'Gameweek not found');
      const gw = await tx.gameweek.findUniqueOrThrow({ where: { id: gameweekId }, include: { ruleVersion: true } });
      if (gw.status !== 'LOCKED' && gw.status !== 'SCORING') throw new ConflictError('INVALID_GAMEWEEK_STATE', `Gameweek must be LOCKED or SCORING (is ${gw.status})`);
      const rules = gw.ruleVersion.resolved as unknown as RuleConfig;

      const matches = await tx.match.findMany({ where: { gameweekId, status: { not: 'CANCELLED' } }, select: { id: true, status: true } });
      if (matches.length === 0) throw new ConflictError('NO_MATCHES', 'This gameweek has no matches to score');
      const open = matches.filter((x) => x.status !== 'SCORED');
      if (open.length) throw new ConflictError('MATCHES_NOT_SCORED', 'Score or cancel every match first', { matchIds: open.map((x) => x.id) });

      const pts = await tx.playerPoints.findMany({ where: { gameweekId, isCurrent: true }, select: { playerId: true, baseCentipoints: true } });
      const base = new Map<string, number>();
      for (const p of pts) base.set(p.playerId, (base.get(p.playerId) ?? 0) + p.baseCentipoints);

      const snaps = await tx.gameweekSquadSnapshot.findMany({ where: { gameweekId } });
      const teamIds = [...new Set(snaps.map((s) => s.teamId))];
      const teams = await tx.fantasyTeam.findMany({ where: { id: { in: teamIds } } });
      const players = await tx.player.findMany({ where: { id: { in: [...new Set(snaps.map((s) => s.playerId))] } }, select: { id: true, linkedUserId: true } });
      const linked = new Map(players.map((p) => [p.id, p.linkedUserId]));

      // captain: this gameweek's pick, else carry over the most recent earlier pick still in the squad
      const picks = await tx.captainSelection.findMany({
        where: { teamId: { in: teamIds }, gameweek: { leagueId, number: { lte: gw.number } } },
        include: { gameweek: { select: { number: true } } },
      });
      const penalties = await tx.transfer.groupBy({ by: ['teamId'], where: { gameweekId, teamId: { in: teamIds } }, _sum: { penaltyPoints: true } });
      const penaltyOf = new Map(penalties.map((p) => [p.teamId, p._sum.penaltyPoints ?? 0]));

      const usages = await tx.fantasyCardUsage.findMany({ where: { gameweekId, teamId: { in: teamIds } }, include: { inventory: { include: { definition: true } } } });

      const last = await tx.teamGameweekPoints.findFirst({ where: { gameweekId }, orderBy: { calculationVersion: 'desc' }, select: { calculationVersion: true } });
      const calculationVersion = (last?.calculationVersion ?? 0) + 1;
      await tx.teamGameweekPoints.updateMany({ where: { gameweekId, isCurrent: true }, data: { isCurrent: false } });

      const out = teams.map((team) => {
        const squad = snaps.filter((s) => s.teamId === team.id);
        const inSquad = new Set(squad.map((s) => s.playerId));
        const mine = picks.filter((p) => p.teamId === team.id).sort((a, b) => b.gameweek.number - a.gameweek.number);
        const captainPlayerId = mine.find((p) => inSquad.has(p.playerId))?.playerId ?? null;
        const input: TeamPlayerInput[] = squad.map((s) => ({ playerId: s.playerId, slot: s.slot, baseCentipoints: base.get(s.playerId) ?? 0, linkedUserId: linked.get(s.playerId) ?? null }));
        const chosen = usages.filter((u) => u.teamId === team.id).map((u) => u.inventory.definition.type);
        // Triple Captain with no usable captain (e.g. sold) would be meaningless: drop it and say so.
        const droppedCards = chosen.filter((c) => c === 'TRIPLE_CAPTAIN' && captainPlayerId === null);
        const activeCards = chosen.filter((c) => !droppedCards.includes(c));
        const res = computeTeamScore({ ownerUserId: team.ownerId, captainPlayerId, players: input, activeCards, rules, transferPenaltyPoints: penaltyOf.get(team.id) ?? 0 });
        return { team, res, captainPlayerId, activeCards, droppedCards };
      });

      if (out.length) {
        await tx.teamGameweekPoints.createMany({
          data: out.map(({ team, res, captainPlayerId, activeCards, droppedCards }) => ({
            teamId: team.id, gameweekId, calculationVersion, ruleVersionId: gw.ruleVersionId,
            playersCentipoints: res.playersCentipoints, transferPenaltyCentipoints: res.transferPenaltyCentipoints, totalCentipoints: res.totalCentipoints,
            breakdown: json({ captainPlayerId, activeCards, droppedCards, players: res.players }), isCurrent: true,
          })),
        });
      }
      if (gw.status === 'LOCKED') await tx.gameweek.update({ where: { id: gameweekId }, data: { status: 'SCORING' } });
      await this.audit.record(tx, { leagueId, actorId, action: 'gameweek.scored', resourceType: 'Gameweek', resourceId: gameweekId, after: { calculationVersion, teams: out.length } });
      return { gameweekId, calculationVersion, teams: out.length };
    });
  }

  /** Publishes results. Refuses if any match changed after the last team calculation (stale totals). */
  async finalizeGameweek(leagueId: string, actorId: string, gameweekId: string) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Gameweek" WHERE id = ${gameweekId}::uuid AND "leagueId" = ${leagueId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundError('GAMEWEEK_NOT_FOUND', 'Gameweek not found');
      const gw = await tx.gameweek.findUniqueOrThrow({ where: { id: gameweekId } });
      if (gw.status !== 'SCORING') throw new ConflictError('INVALID_GAMEWEEK_STATE', `Gameweek must be SCORING (is ${gw.status})`);
      const unscored = await tx.match.count({ where: { gameweekId, status: { notIn: ['SCORED', 'CANCELLED'] } } });
      if (unscored > 0) throw new ConflictError('MATCHES_NOT_SCORED', 'A match was corrected after scoring; rescore it and the gameweek first');
      const [lastPlayer, lastTeam] = await Promise.all([
        tx.playerPoints.findFirst({ where: { gameweekId, isCurrent: true }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
        tx.teamGameweekPoints.findFirst({ where: { gameweekId, isCurrent: true }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
      ]);
      if (lastPlayer && (!lastTeam || lastPlayer.createdAt > lastTeam.createdAt)) {
        throw new ConflictError('STALE_TEAM_POINTS', 'Player points changed after the last gameweek calculation; re-run gameweek scoring');
      }
      const now = new Date();
      await tx.gameweek.update({ where: { id: gameweekId }, data: { status: 'FINALIZED', resultsPublishedAt: now } });
      await this.audit.record(tx, { leagueId, actorId, action: 'gameweek.finalized', resourceType: 'Gameweek', resourceId: gameweekId });
      // same transaction: members are told exactly when results are really published
      await this.notifications.notifyLeagueMembers(tx, leagueId, 'GAMEWEEK_RESULTS_PUBLISHED', `gw:${gameweekId}`, { leagueId, gameweekId, gameweekNumber: gw.number });
      return { gameweekId, status: 'FINALIZED' as const, resultsPublishedAt: now };
    });
  }

  /** Totals for everyone only after finalization (admins can preview while SCORING). */
  async gameweekPoints(leagueId: string, gameweekId: string, role: Role) {
    const gw = await this.prisma.gameweek.findFirst({ where: { id: gameweekId, leagueId } });
    if (!gw) throw new NotFoundError('GAMEWEEK_NOT_FOUND', 'Gameweek not found');
    const visible = gw.status === 'FINALIZED' || (gw.status === 'SCORING' && isAdminRole(role));
    if (!visible) throw new ConflictError('RESULTS_NOT_PUBLISHED', 'Results are not published yet');
    const rows = await this.prisma.teamGameweekPoints.findMany({ where: { gameweekId, isCurrent: true }, include: { team: { select: { name: true } } }, orderBy: { totalCentipoints: 'desc' } });
    return rows.map((r, i) => ({ rank: i + 1, teamId: r.teamId, teamName: r.team.name, totalCentipoints: r.totalCentipoints, playersCentipoints: r.playersCentipoints, transferPenaltyCentipoints: r.transferPenaltyCentipoints }));
  }

  /** The caller's own breakdown, available as soon as the gameweek is being scored. */
  async myGameweekPoints(leagueId: string, gameweekId: string, userId: string) {
    const gw = await this.prisma.gameweek.findFirst({ where: { id: gameweekId, leagueId } });
    if (!gw) throw new NotFoundError('GAMEWEEK_NOT_FOUND', 'Gameweek not found');
    const team = await this.prisma.fantasyTeam.findUnique({ where: { leagueId_ownerId: { leagueId, ownerId: userId } } });
    if (!team) throw new NotFoundError('TEAM_NOT_FOUND', 'You have no team in this league yet');
    const row = await this.prisma.teamGameweekPoints.findFirst({ where: { teamId: team.id, gameweekId, isCurrent: true } });
    if (!row) throw new NotFoundError('NO_POINTS', 'No points calculated for your team in this gameweek');
    return { gameweekId, finalized: gw.status === 'FINALIZED', totalCentipoints: row.totalCentipoints, playersCentipoints: row.playersCentipoints, transferPenaltyCentipoints: row.transferPenaltyCentipoints, breakdown: row.breakdown };
  }
}

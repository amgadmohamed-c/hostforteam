import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { computeStandings, rankMovement } from '../domain/leaderboard/standings';
import { ConflictError, NotFoundError } from '../domain/errors';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class LeaderboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Season standings from the CURRENT calculation of every FINALIZED gameweek only, so unpublished
   * (SCORING) results never leak through the leaderboard. Movement compares with the previous finalized gameweek.
   */
  async standings(leagueId: string, upToGameweek?: number) {
    const [teams, gameweeks] = await Promise.all([
      this.prisma.fantasyTeam.findMany({ where: { leagueId }, select: { id: true, name: true } }),
      this.prisma.gameweek.findMany({
        where: { leagueId, status: 'FINALIZED', ...(upToGameweek ? { number: { lte: upToGameweek } } : {}) },
        select: { id: true, number: true },
        orderBy: { number: 'asc' },
      }),
    ]);
    const numberById = new Map(gameweeks.map((g) => [g.id, g.number]));
    const rows = gameweeks.length
      ? await this.prisma.teamGameweekPoints.findMany({
          where: { gameweekId: { in: gameweeks.map((g) => g.id) }, isCurrent: true },
          select: { teamId: true, gameweekId: true, totalCentipoints: true },
        })
      : [];
    const scores = rows.map((r) => ({ teamId: r.teamId, gameweekNumber: numberById.get(r.gameweekId) as number, totalCentipoints: r.totalCentipoints }));
    const teamIds = teams.map((t) => t.id);
    const latest = gameweeks.at(-1)?.number ?? 0;
    const current = computeStandings(scores, teamIds, latest || undefined);
    const movement = gameweeks.length > 1 ? rankMovement(current, computeStandings(scores, teamIds, gameweeks[gameweeks.length - 2]?.number)) : null;
    const names = new Map(teams.map((t) => [t.id, t.name]));
    return {
      afterGameweek: latest || null,
      standings: current.map((r) => ({ ...r, teamName: names.get(r.teamId) as string, movement: movement ? (movement.get(r.teamId) ?? null) : null })),
    };
  }

  async listAwards(leagueId: string) {
    const rows = await this.prisma.weeklyAward.findMany({
      where: { leagueId },
      include: { gameweek: { select: { number: true } }, player: { select: { name: true } } },
      orderBy: { gameweek: { number: 'desc' } },
    });
    return rows.map((a) => ({ gameweekId: a.gameweekId, gameweekNumber: a.gameweek.number, playerId: a.playerId, playerName: a.player.name, reason: a.reason, createdAt: a.createdAt }));
  }

  /**
   * One award per league per gameweek (UNIQUE(leagueId, gameweekId)); setting it again replaces the winner
   * (audited with before/after). Only after results are published, and it never touches any points.
   * Members are told once per distinct winner (dedupeKey), so a no-change resubmit sends nothing.
   */
  async setAward(leagueId: string, actorId: string, gameweekId: string, dto: { playerId: string; reason: string }) {
    return this.prisma.$transaction(async (tx) => {
      const gw = await tx.gameweek.findFirst({ where: { id: gameweekId, leagueId } });
      if (!gw) throw new NotFoundError('GAMEWEEK_NOT_FOUND', 'Gameweek not found');
      if (gw.status !== 'FINALIZED') throw new ConflictError('RESULTS_NOT_PUBLISHED', 'Awards can only be set after the gameweek is finalized');
      const player = await tx.player.findFirst({ where: { id: dto.playerId, leagueId } });
      if (!player) throw new NotFoundError('PLAYER_NOT_FOUND', 'Player not found in this league');
      const existing = await tx.weeklyAward.findUnique({ where: { leagueId_gameweekId: { leagueId, gameweekId } } });
      const award = await tx.weeklyAward.upsert({
        where: { leagueId_gameweekId: { leagueId, gameweekId } },
        create: { leagueId, gameweekId, playerId: dto.playerId, reason: dto.reason, decidedById: actorId },
        update: { playerId: dto.playerId, reason: dto.reason, decidedById: actorId },
      });
      await this.audit.record(tx, {
        leagueId, actorId, action: existing ? 'award.replaced' : 'award.set', resourceType: 'WeeklyAward', resourceId: award.id,
        before: existing ? { playerId: existing.playerId, reason: existing.reason } : undefined,
        after: { gameweekId, playerId: dto.playerId, reason: dto.reason },
      });
      await this.notifications.notifyLeagueMembers(tx, leagueId, 'WEEKLY_AWARD', `gw:${gameweekId}:player:${dto.playerId}`, {
        leagueId, gameweekId, gameweekNumber: gw.number, playerId: dto.playerId, playerName: player.name,
      });
      return { gameweekId, gameweekNumber: gw.number, playerId: player.id, playerName: player.name, reason: award.reason, replaced: Boolean(existing) };
    });
  }
}

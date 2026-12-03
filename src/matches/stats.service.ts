import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ConflictError, NotFoundError } from '../domain/errors';
import { assertStatsConsistent } from '../domain/matches/lineup';
import { PlayerMatchStats } from '../domain/scoring/engine';
import { PrismaService } from '../prisma/prisma.service';
import { StatLineDto } from './dto/match.dto';
import { lockMatch } from './matches.service';

const FIELDS = ['minutesPlayed', 'started', 'goals', 'assists', 'cleanSheet', 'saves', 'penaltiesSaved', 'goalsConceded', 'defensiveContributions', 'yellowCards', 'redCards', 'ownGoals'] as const;
const canonical = (s: Record<string, unknown>): string => JSON.stringify(FIELDS.map((k) => s[k]));

@Injectable()
export class StatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Append-only. Two admins can submit different numbers for the same player; nothing is overwritten. */
  async submit(leagueId: string, actorId: string, matchId: string, playerId: string, stats: StatLineDto) {
    const match = await this.prisma.match.findFirst({ where: { id: matchId, leagueId } });
    if (!match) throw new NotFoundError('MATCH_NOT_FOUND', 'Match not found');
    if (!['IN_PROGRESS', 'COMPLETED', 'SCORED'].includes(match.status)) throw new ConflictError('INVALID_MATCH_STATE', `Stats can't be entered while the match is ${match.status}`);
    const lineup = await this.prisma.matchLineup.findUnique({ where: { matchId_playerId: { matchId, playerId } } });
    if (!lineup) throw new NotFoundError('PLAYER_NOT_IN_MATCH', 'That player is not in this match');
    assertStatsConsistent(stats as PlayerMatchStats, lineup.role);
    const row = await this.prisma.matchStatisticSubmission.create({ data: { matchId, playerId, submittedById: actorId, payload: { ...stats } as Prisma.InputJsonValue } });
    return { submissionId: row.id, playerId, createdAt: row.createdAt };
  }

  /** Admin view: per player, every submission plus whether they agree and what (if anything) is confirmed. */
  async overview(leagueId: string, matchId: string) {
    const match = await this.prisma.match.findFirst({ where: { id: matchId, leagueId } });
    if (!match) throw new NotFoundError('MATCH_NOT_FOUND', 'Match not found');
    const [subs, confirmed] = await Promise.all([
      this.prisma.matchStatisticSubmission.findMany({ where: { matchId }, orderBy: { createdAt: 'asc' } }),
      this.prisma.matchStatistic.findMany({ where: { matchId } }),
    ]);
    const byPlayer = new Map<string, typeof subs>();
    for (const s of subs) byPlayer.set(s.playerId, [...(byPlayer.get(s.playerId) ?? []), s]);
    return {
      players: [...byPlayer.entries()].map(([playerId, list]) => {
        const distinct = new Set(list.map((s) => canonical(s.payload as Record<string, unknown>)));
        const c = confirmed.find((x) => x.playerId === playerId);
        return {
          playerId,
          submissions: list.map((s) => ({ id: s.id, submittedById: s.submittedById, createdAt: s.createdAt, payload: s.payload })),
          conflicting: distinct.size > 1,
          confirmed: c ? { revision: c.revision, status: c.status } : null,
        };
      }),
    };
  }

  /**
   * Confirm one submission as the official stat line (creates revision 1, or revision+1 on a correction).
   * Correcting a SCORED match moves it back to COMPLETED so it is visibly "needs rescoring".
   */
  async confirm(leagueId: string, actorId: string, matchId: string, submissionId: string) {
    return this.prisma.$transaction(async (tx) => {
      const match = await lockMatch(tx, leagueId, matchId);
      if (!['IN_PROGRESS', 'COMPLETED', 'SCORED'].includes(match.status)) throw new ConflictError('INVALID_MATCH_STATE', `Match is ${match.status}`);
      const sub = await tx.matchStatisticSubmission.findFirst({ where: { id: submissionId, matchId } });
      if (!sub) throw new NotFoundError('SUBMISSION_NOT_FOUND', 'Submission not found for this match');
      const s = sub.payload as unknown as PlayerMatchStats;
      const data = {
        minutesPlayed: s.minutesPlayed, started: s.started, goals: s.goals, assists: s.assists, cleanSheet: s.cleanSheet, saves: s.saves,
        penaltiesSaved: s.penaltiesSaved, goalsConceded: s.goalsConceded, defensiveContributions: s.defensiveContributions,
        yellowCards: s.yellowCards, redCards: s.redCards, ownGoals: s.ownGoals, status: 'CONFIRMED' as const, confirmedById: actorId,
      };
      const prev = await tx.matchStatistic.findUnique({ where: { matchId_playerId: { matchId, playerId: sub.playerId } } });
      const stat = prev
        ? await tx.matchStatistic.update({ where: { id: prev.id }, data: { ...data, revision: prev.revision + 1 } })
        : await tx.matchStatistic.create({ data: { ...data, matchId, playerId: sub.playerId, revision: 1 } });
      let needsRescore = false;
      if (match.status === 'SCORED') {
        await tx.match.update({ where: { id: matchId }, data: { status: 'COMPLETED' } });
        needsRescore = true;
      }
      await this.audit.record(tx, { leagueId, actorId, action: 'stats.confirmed', resourceType: 'MatchStatistic', resourceId: stat.id, before: prev ? { revision: prev.revision } : undefined, after: { revision: stat.revision, submissionId, playerId: sub.playerId } });
      return { statisticId: stat.id, playerId: sub.playerId, revision: stat.revision, needsRescore };
    });
  }

  async confirmed(leagueId: string, matchId: string) {
    const match = await this.prisma.match.findFirst({ where: { id: matchId, leagueId } });
    if (!match) throw new NotFoundError('MATCH_NOT_FOUND', 'Match not found');
    return this.prisma.matchStatistic.findMany({ where: { matchId }, orderBy: { playerId: 'asc' } });
  }
}

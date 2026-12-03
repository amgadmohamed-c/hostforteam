import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { NotFoundError } from '../domain/errors';
import { PrismaService } from '../prisma/prisma.service';

export type NotificationType = 'GAMEWEEK_RESULTS_PUBLISHED' | 'WEEKLY_AWARD';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Writes one row per user INSIDE the caller's transaction, so a notification exists exactly when the
   * event committed. `scopeKey` identifies the event (e.g. `gw:<id>`); the per-user dedupeKey makes a
   * retried or re-run job a no-op instead of a duplicate (UNIQUE(dedupeKey) + skipDuplicates).
   */
  async notifyUsers(tx: Prisma.TransactionClient, userIds: string[], type: NotificationType, scopeKey: string, payload: Prisma.InputJsonValue): Promise<number> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return 0;
    const res = await tx.notification.createMany({
      data: unique.map((userId) => ({ userId, type, payload, dedupeKey: `${type}:${scopeKey}:${userId}` })),
      skipDuplicates: true,
    });
    return res.count;
  }

  /** Every ACTIVE member of the league (left members are excluded). */
  async notifyLeagueMembers(tx: Prisma.TransactionClient, leagueId: string, type: NotificationType, scopeKey: string, payload: Prisma.InputJsonValue): Promise<number> {
    const members = await tx.leagueMembership.findMany({ where: { leagueId, leftAt: null }, select: { userId: true } });
    return this.notifyUsers(tx, members.map((m) => m.userId), type, scopeKey, payload);
  }

  /** Newest first. Cursor = id of the last row of the previous page. */
  async list(userId: string, opts: { unreadOnly?: boolean; limit?: number; cursor?: string }) {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const rows = await this.prisma.notification.findMany({
      where: { userId, ...(opts.unreadOnly ? { readAt: null } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
      select: { id: true, type: true, payload: true, readAt: true, createdAt: true },
    });
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    return { items, nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null };
  }

  async unreadCount(userId: string) {
    return { unread: await this.prisma.notification.count({ where: { userId, readAt: null } }) };
  }

  /** Idempotent: marking an already-read notification succeeds. Someone else's id is a 404. */
  async markRead(userId: string, id: string) {
    const res = await this.prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
    if (res.count === 0) {
      const exists = await this.prisma.notification.findFirst({ where: { id, userId }, select: { id: true } });
      if (!exists) throw new NotFoundError('NOTIFICATION_NOT_FOUND', 'Notification not found');
    }
    return { id, read: true };
  }

  async markAllRead(userId: string) {
    const res = await this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
    return { marked: res.count };
  }
}

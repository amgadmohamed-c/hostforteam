import { NotificationsService } from './notifications.service';

function world() {
  const rows: any[] = [];
  const tx: any = {
    leagueMembership: { findMany: async ({ where }: any) => [{ userId: 'u1' }, { userId: 'u2' }].filter(() => where.leftAt === null) },
    notification: {
      createMany: async ({ data, skipDuplicates }: any) => {
        let count = 0;
        for (const d of data) {
          if (rows.some((r) => r.dedupeKey === d.dedupeKey)) { if (!skipDuplicates) throw new Error('dup'); continue; }
          rows.push({ ...d, readAt: null }); count++;
        }
        return { count };
      },
    },
  };
  const prisma: any = {
    notification: {
      updateMany: async ({ where, data }: any) => {
        const hit = rows.filter((r) => (where.id ? r.id === where.id : true) && r.userId === where.userId && r.readAt === null);
        hit.forEach((r) => Object.assign(r, data));
        return { count: hit.length };
      },
      findFirst: async ({ where }: any) => rows.find((r) => r.id === where.id && r.userId === where.userId) ?? null,
      count: async ({ where }: any) => rows.filter((r) => r.userId === where.userId && r.readAt === null).length,
    },
  };
  return { svc: new NotificationsService(prisma), tx, rows };
}

describe('NotificationsService', () => {
  it('notifies every active member once; re-running the same event creates nothing new', async () => {
    const { svc, tx, rows } = world();
    expect(await svc.notifyLeagueMembers(tx, 'L', 'GAMEWEEK_RESULTS_PUBLISHED', 'gw:1', { a: 1 })).toBe(2);
    expect(await svc.notifyLeagueMembers(tx, 'L', 'GAMEWEEK_RESULTS_PUBLISHED', 'gw:1', { a: 1 })).toBe(0);
    expect(rows.map((r) => r.dedupeKey).sort()).toEqual(['GAMEWEEK_RESULTS_PUBLISHED:gw:1:u1', 'GAMEWEEK_RESULTS_PUBLISHED:gw:1:u2']);
  });
  it('a different event scope is a new notification', async () => {
    const { svc, tx } = world();
    await svc.notifyUsers(tx, ['u1', 'u1'], 'WEEKLY_AWARD', 'gw:1:player:a', {});
    expect(await svc.notifyUsers(tx, ['u1'], 'WEEKLY_AWARD', 'gw:1:player:b', {})).toBe(1);
  });
  it('markRead is idempotent for the owner and a 404 for anyone else', async () => {
    const { svc, tx, rows } = world();
    await svc.notifyUsers(tx, ['u1'], 'WEEKLY_AWARD', 's', {});
    rows[0].id = 'n1';
    await expect(svc.markRead('u1', 'n1')).resolves.toEqual({ id: 'n1', read: true });
    await expect(svc.markRead('u1', 'n1')).resolves.toEqual({ id: 'n1', read: true });
    await expect(svc.markRead('u2', 'n1')).rejects.toMatchObject({ code: 'NOTIFICATION_NOT_FOUND', httpStatus: 404 });
  });
  it('unread count drops after read-all', async () => {
    const { svc, tx } = world();
    await svc.notifyUsers(tx, ['u1'], 'WEEKLY_AWARD', 'a', {});
    await svc.notifyUsers(tx, ['u1'], 'WEEKLY_AWARD', 'b', {});
    expect(await svc.unreadCount('u1')).toEqual({ unread: 2 });
    expect(await svc.markAllRead('u1')).toEqual({ marked: 2 });
    expect(await svc.unreadCount('u1')).toEqual({ unread: 0 });
  });
});

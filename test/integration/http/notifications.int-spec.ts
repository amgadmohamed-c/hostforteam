import { HttpHarness, bootHttp, errCode } from './http-harness';

/** Personal notification inbox. No league guard: every route is scoped to the caller. */
describe('notifications (HTTP)', () => {
  let h: HttpHarness;
  beforeAll(async () => {
    h = await bootHttp();
  });
  afterAll(async () => h?.close());

  it('every route requires a token', async () => {
    await h.http().get('/api/v1/notifications').expect(401);
    await h.http().get('/api/v1/notifications/unread-count').expect(401);
    await h.http().post('/api/v1/notifications/read-all').expect(401);
    await h.http().post('/api/v1/notifications/11111111-1111-4111-8111-111111111111/read').expect(401);
  });

  it('list starts empty with a cursor contract; unread-count is 0; read-all is safe on empty', async () => {
    const u = await h.registerVerified('n');
    const list = await h.http().get('/api/v1/notifications').set(h.auth(u)).expect(200);
    expect(list.body).toEqual({ items: [], nextCursor: null });
    const unread = await h.http().get('/api/v1/notifications/unread-count').set(h.auth(u)).expect(200);
    expect(unread.body).toEqual({ unread: 0 });
    await h.http().post('/api/v1/notifications/read-all').set(h.auth(u)).expect(200);
  });

  it('reading an unknown notification is 404 NOTIFICATION_NOT_FOUND; malformed id is 400', async () => {
    const u = await h.registerVerified('n2');
    const res = await h.http().post('/api/v1/notifications/11111111-1111-4111-8111-111111111111/read').set(h.auth(u)).expect(404);
    expect(errCode(res)).toBe('NOTIFICATION_NOT_FOUND');
    await h.http().post('/api/v1/notifications/not-a-uuid/read').set(h.auth(u)).expect(400);
  });

  it('query validation: limit bounds and unreadOnly flag', async () => {
    const u = await h.registerVerified('n3');
    await h.http().get('/api/v1/notifications?limit=0').set(h.auth(u)).expect(400);
    await h.http().get('/api/v1/notifications?limit=101').set(h.auth(u)).expect(400);
    const ok = await h.http().get('/api/v1/notifications?unreadOnly=true&limit=5').set(h.auth(u)).expect(200);
    expect(ok.body.items).toEqual([]);
  });

  it('the inbox is personal: another user cannot read or mark my notification', async () => {
    const a = await h.registerVerified('n4a');
    const b = await h.registerVerified('n4b');
    const n = await h.prisma.notification.create({ data: { userId: a.id, type: 'TEST', payload: {}, dedupeKey: h.unique() } });
    const denied = await h.http().post(`/api/v1/notifications/${n.id}/read`).set(h.auth(b)).expect(404);
    expect(errCode(denied)).toBe('NOTIFICATION_NOT_FOUND');
    const before = await h.http().get('/api/v1/notifications/unread-count').set(h.auth(a)).expect(200);
    expect(before.body.unread).toBe(1);
    await h.http().post(`/api/v1/notifications/${n.id}/read`).set(h.auth(a)).expect(200);
    const after = await h.http().get('/api/v1/notifications/unread-count').set(h.auth(a)).expect(200);
    expect(after.body.unread).toBe(0);
    const list = await h.http().get('/api/v1/notifications').set(h.auth(a)).expect(200);
    expect(list.body.items.some((i: { id: string }) => i.id === n.id)).toBe(true);
  });
});

import { DEFAULT_RULE_CONFIG } from '../domain/rules/defaults';
import { MarketService } from './market.service';

const NOW = new Date();
function world(o: { prices?: Record<string, number>; agg?: any[]; openGw?: boolean; published?: any; dupPublished?: boolean; status?: string; staleOne?: boolean } = {}) {
  const prices: Record<string, number> = { a: 2000, b: 2000, c: 2000, ...(o.prices ?? {}) };
  const state: any = { updates: [] as any[], history: [] as any[], prices };
  const tx: any = {
    $queryRaw: async () => [{ id: 'MU' }],
    ruleConfigurationVersion: { findFirst: async () => ({ id: 'RV', resolved: DEFAULT_RULE_CONFIG }) },
    marketUpdate: {
      findFirst: async () => o.published ?? null,
      findUnique: async ({ where }: any) => (where.id ? { id: 'MU', status: o.status ?? 'PREVIEW', params: state.params } : o.dupPublished ? { id: 'X', status: 'PUBLISHED' } : null),
      findUniqueOrThrow: async () => ({ id: 'MU', status: o.status ?? 'PREVIEW', params: state.params }),
      create: async ({ data }: any) => { const r = { id: 'MU', publishedAt: null, ...data }; state.params = data.params; state.updates.push(r); return r; },
      update: async ({ data }: any) => { Object.assign(state.updates[0] ?? {}, data); return { id: 'MU', publishedAt: data.publishedAt ?? null, periodStart: NOW, periodEnd: NOW, status: data.status ?? 'PREVIEW', ...data }; },
      updateMany: async () => ({ count: 0 }),
    },
    playerPoints: { groupBy: async () => o.agg ?? [
      { playerId: 'a', _sum: { baseCentipoints: 1400 }, _count: { _all: 2 } }, // avg 700 -> rise
      { playerId: 'b', _sum: { baseCentipoints: 200 }, _count: { _all: 2 } },  // avg 100 -> fall
      { playerId: 'c', _sum: { baseCentipoints: 800 }, _count: { _all: 2 } },  // avg 400 -> none
    ] },
    player: {
      findMany: async () => Object.entries(prices).map(([id, priceUnits]) => ({ id, name: id.toUpperCase(), priceUnits })),
      updateMany: async ({ where, data }: any) => {
        if (o.staleOne && where.id === 'b') return { count: 0 };
        if (prices[where.id] !== where.priceUnits) return { count: 0 };
        prices[where.id] = data.priceUnits;
        return { count: 1 };
      },
    },
    gameweek: { findFirst: async () => (o.openGw ? { number: 4 } : null) },
    playerPriceHistory: { createMany: async ({ data }: any) => void state.history.push(...data) },
  };
  const svc = new MarketService({ ...tx, $transaction: async (fn: any) => fn(tx) } as any, { record: async () => undefined } as any);
  return { svc, state };
}

describe('MarketService.preview', () => {
  it('proposes rises/falls from current points and leaves mid-range players alone', async () => {
    const { svc } = world();
    const r = await svc.preview('L', 'U', {});
    expect(r.status).toBe('PREVIEW');
    expect(r.proposals.map((p: any) => [p.playerId, p.direction, p.newPriceUnits])).toEqual([['a', 'RISE', 2060], ['b', 'FALL', 1940]]);
  });
  it('rejects future periods, inverted periods, overlaps and already-published periods', async () => {
    await expect(world().svc.preview('L', 'U', { periodEnd: new Date(Date.now() + 3_600_000) })).rejects.toMatchObject({ code: 'INVALID_PERIOD' });
    await expect(world().svc.preview('L', 'U', { periodStart: new Date(Date.now() + 1000), periodEnd: NOW })).rejects.toMatchObject({ code: 'INVALID_PERIOD' });
    const published = { periodEnd: new Date(Date.now() - 1000) };
    await expect(world({ published }).svc.preview('L', 'U', { periodStart: new Date(Date.now() - 86_400_000) })).rejects.toMatchObject({ code: 'PERIOD_OVERLAP' });
    await expect(world({ dupPublished: true }).svc.preview('L', 'U', {})).rejects.toMatchObject({ code: 'ALREADY_PUBLISHED' });
  });
});

describe('MarketService.publish', () => {
  async function previewed(o: Parameters<typeof world>[0] = {}) {
    const w = world(o);
    await w.svc.preview('L', 'U', {});
    return w;
  }
  it('applies every proposal, writes price history with the market update id, and publishes', async () => {
    const { svc, state } = await previewed();
    const r = await svc.publish('L', 'U', 'MU');
    expect(r).toMatchObject({ status: 'PUBLISHED', changes: 2 });
    expect(state.prices).toMatchObject({ a: 2060, b: 1940, c: 2000 });
    expect(state.history).toEqual([
      expect.objectContaining({ playerId: 'a', marketUpdateId: 'MU', oldPriceUnits: 2000, newPriceUnits: 2060, reason: 'MARKET_RISE' }),
      expect.objectContaining({ playerId: 'b', reason: 'MARKET_FALL' }),
    ]);
  });
  it('refuses while a gameweek is open', async () => {
    const { svc } = await previewed({ openGw: true });
    await expect(svc.publish('L', 'U', 'MU')).rejects.toMatchObject({ code: 'GAMEWEEK_OPEN' });
  });
  it('refuses a stale preview (price changed since) and names the players', async () => {
    const { svc } = await previewed({ staleOne: true });
    await expect(svc.publish('L', 'U', 'MU')).rejects.toMatchObject({ code: 'STALE_PREVIEW', details: { playerIds: ['b'] } });
  });
  it('only a PREVIEW can be published (so publishing twice cannot double-apply)', async () => {
    const w = world({ status: 'PUBLISHED' });
    await w.svc.preview('L', 'U', {}).catch(() => undefined);
    await expect(w.svc.publish('L', 'U', 'MU')).rejects.toMatchObject({ code: 'INVALID_MARKET_STATE' });
  });
});

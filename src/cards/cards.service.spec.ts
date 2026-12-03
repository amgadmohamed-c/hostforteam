import { DEFAULT_RULE_CONFIG } from '../domain/rules/defaults';
import { RuleConfig } from '../domain/rules/schema';
import { CardsService } from './cards.service';

function world(o: { rules?: RuleConfig; used?: string[]; prevSnapshot?: boolean; transfers?: number; captain?: boolean; items?: any[]; deadline?: Date; prior?: any } = {}) {
  const state: any = { usages: [] as any[], items: o.items ?? [{ id: 'i1', consumedAt: null }], cancelled: [] };
  const gw = { id: 'G', number: 3, status: 'OPEN', marketLocked: false, transferDeadline: o.deadline ?? new Date(Date.now() + 3_600_000), ruleVersion: { resolved: o.rules ?? DEFAULT_RULE_CONFIG } };
  const tx: any = {
    $queryRaw: async () => [],
    fantasyTeam: { findUnique: async () => ({ id: 'T' }) },
    fantasyCardUsage: {
      findUnique: async () => o.prior ?? null,
      findMany: async () => (o.used ?? []).map((t) => ({ inventory: { definition: { type: t } } })),
      create: async ({ data }: any) => { const r = { id: 'u1', activatedAt: new Date(), ...data }; state.usages.push(r); return r; },
    },
    gameweek: { findFirst: async () => ({ id: 'G' }), findUniqueOrThrow: async () => gw },
    gameweekSquadSnapshot: { findFirst: async () => (o.prevSnapshot ? { id: 's' } : null) },
    transfer: { count: async () => o.transfers ?? 0 },
    captainSelection: { findUnique: async () => (o.captain ? { id: 'c' } : null) },
    fantasyCardInventory: {
      findFirst: async () => state.items.find((i: any) => !i.consumedAt) ?? null,
      updateMany: async ({ where }: any) => { const it = state.items.find((i: any) => i.id === where.id && !i.consumedAt); if (!it) return { count: 0 }; it.consumedAt = new Date(); return { count: 1 }; },
    },
  };
  const svc = new CardsService({ ...tx, $transaction: async (fn: any) => fn(tx) } as any, { record: async () => undefined } as any);
  return { svc, state };
}

describe('CardsService.activate', () => {
  it('consumes a card and records the usage', async () => {
    const { svc, state } = world();
    expect(await svc.activate('L', 'U', 'WILDCARD', 'key-00000001')).toMatchObject({ type: 'WILDCARD', gameweekId: 'G', replayed: false });
    expect(state.items[0].consumedAt).toBeTruthy();
    expect(state.usages).toHaveLength(1);
  });
  it('replays the same idempotency key, and rejects it for a different card', async () => {
    const prior = { id: 'u0', gameweekId: 'G', inventory: { definition: { type: 'WILDCARD' } } };
    const { svc, state } = world({ prior });
    expect(await svc.activate('L', 'U', 'WILDCARD', 'key-00000001')).toMatchObject({ usageId: 'u0', replayed: true });
    expect(state.usages).toHaveLength(0);
    await expect(svc.activate('L', 'U', 'BENCH_BOOST', 'key-00000001')).rejects.toMatchObject({ code: 'IDEMPOTENCY_MISMATCH' });
  });
  it('enforces the per-gameweek card limit and availability', async () => {
    await expect(world({ used: ['BENCH_BOOST'] }).svc.activate('L', 'U', 'WILDCARD', 'key-00000002')).rejects.toMatchObject({ code: 'CARD_LIMIT' });
    await expect(world({ items: [{ id: 'i1', consumedAt: new Date() }] }).svc.activate('L', 'U', 'WILDCARD', 'key-00000003')).rejects.toMatchObject({ code: 'NO_CARD_AVAILABLE' });
  });
  it('is blocked after the deadline', async () => {
    await expect(world({ deadline: new Date(Date.now() - 1000) }).svc.activate('L', 'U', 'WILDCARD', 'key-00000004')).rejects.toMatchObject({ code: 'DEADLINE_PASSED' });
  });
  it('Free Hit needs a previous squad and no transfers made yet', async () => {
    await expect(world({ prevSnapshot: false }).svc.activate('L', 'U', 'FREE_HIT', 'key-00000005')).rejects.toMatchObject({ code: 'FREE_HIT_UNAVAILABLE' });
    await expect(world({ prevSnapshot: true, transfers: 1 }).svc.activate('L', 'U', 'FREE_HIT', 'key-00000006')).rejects.toMatchObject({ code: 'FREE_HIT_AFTER_TRANSFERS' });
    await expect(world({ prevSnapshot: true }).svc.activate('L', 'U', 'FREE_HIT', 'key-00000007')).resolves.toMatchObject({ type: 'FREE_HIT' });
  });
  it('Triple Captain needs a captain chosen this gameweek', async () => {
    await expect(world({ captain: false }).svc.activate('L', 'U', 'TRIPLE_CAPTAIN', 'key-00000008')).rejects.toMatchObject({ code: 'CAPTAIN_REQUIRED' });
    await expect(world({ captain: true }).svc.activate('L', 'U', 'TRIPLE_CAPTAIN', 'key-00000009')).resolves.toMatchObject({ type: 'TRIPLE_CAPTAIN' });
  });
});

describe('CardsService.restoreFreeHitSquads', () => {
  it('puts the previous squad and pre-gameweek budget back, and audits it', async () => {
    const state: any = { slots: [{ playerId: 'free-hit-1' }], created: [] as any[], team: { budgetUnits: 500 }, audits: [] as any[] };
    const tx: any = {
      fantasyCardUsage: { findMany: async () => [{ teamId: 'T' }] },
      gameweek: { findFirst: async () => ({ id: 'G2' }) },
      gameweekSquadSnapshot: { findMany: async () => [{ playerId: 'orig-1', slot: 'STARTER', assignedPosition: 'MID' }, { playerId: 'orig-2', slot: 'SUBSTITUTE', assignedPosition: 'ST' }] },
      transfer: { findFirst: async () => ({ budgetBeforeUnits: 9000 }) },
      fantasyTeam: { findUniqueOrThrow: async () => ({ id: 'T', budgetUnits: 500 }), update: async ({ data }: any) => void (state.team = data) },
      fantasySquadSlot: { deleteMany: async () => void (state.slots = []), createMany: async ({ data }: any) => void state.created.push(...data) },
    };
    const svc = new CardsService({} as any, { record: async (_t: any, e: any) => void state.audits.push(e) } as any);
    expect(await svc.restoreFreeHitSquads(tx, 'L', 'G', 3, 'U')).toBe(1);
    expect(state.slots).toEqual([]);
    expect(state.created.map((c: any) => c.playerId)).toEqual(['orig-1', 'orig-2']);
    expect(state.team.budgetUnits).toBe(9000);
    expect(state.audits[0]).toMatchObject({ action: 'card.free_hit_restored', before: { budgetUnits: 500 }, after: { budgetUnits: 9000, squadPlayers: 2 } });
  });
  it('does nothing when no team used Free Hit', async () => {
    const tx: any = { fantasyCardUsage: { findMany: async () => [] } };
    expect(await new CardsService({} as any, {} as any).restoreFreeHitSquads(tx, 'L', 'G', 3, 'U')).toBe(0);
  });
});

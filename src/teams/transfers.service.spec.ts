import { DEFAULT_RULE_CONFIG } from '../domain/rules/defaults';
import { TransfersService } from './transfers.service';

/** In-memory Prisma stand-in covering only the calls TransfersService makes. Real concurrency needs Postgres. */
function world(opts: { locked?: boolean; deadline?: Date; everLocked?: boolean; budget?: number; squad?: any[]; cards?: string[] } = {}) {
  const players: Record<string, any> = {
    p1: { id: 'p1', leagueId: 'L', primaryPosition: 'MID', secondaryPosition: null, priceUnits: 1000, eligibility: 'ELIGIBLE', archivedAt: null },
    p2: { id: 'p2', leagueId: 'L', primaryPosition: 'MID', secondaryPosition: null, priceUnits: 1500, eligibility: 'ELIGIBLE', archivedAt: null },
    p3: { id: 'p3', leagueId: 'L', primaryPosition: 'ST', secondaryPosition: null, priceUnits: 500, eligibility: 'INELIGIBLE', archivedAt: null },
  };
  const state = {
    team: { id: 'T', version: 0, budgetUnits: opts.budget ?? 10_000 },
    slots: [...(opts.squad ?? [])] as any[],
    transfers: [] as any[],
    capDeletes: undefined as any[] | undefined,
  };
  const gw = {
    id: 'G', status: 'OPEN', marketLocked: opts.locked ?? false, transferDeadline: opts.deadline ?? new Date(Date.now() + 3600_000),
    ruleVersionId: 'RV', ruleVersion: { resolved: DEFAULT_RULE_CONFIG },
  };
  const tx: any = {
    $queryRaw: async () => [],
    fantasyTeam: {
      findUnique: async () => ({ id: 'T' }),
      findUniqueOrThrow: async () => ({ ...state.team, slots: state.slots.map((s) => ({ ...s, player: players[s.playerId] })) }),
      updateMany: async ({ where, data }: any) => {
        if (where.version !== state.team.version) return { count: 0 };
        state.team = { ...state.team, budgetUnits: data.budgetUnits, version: state.team.version + 1 };
        return { count: 1 };
      },
    },
    transfer: {
      findUnique: async ({ where }: any) => state.transfers.find((t) => t.idempotencyKey === where.teamId_idempotencyKey.idempotencyKey) ?? null,
      count: async () => state.transfers.filter((t) => t.consumesTransfer).length,
      create: async ({ data }: any) => {
        // real Prisma returns null (never undefined) for unset optional columns
        const nulls = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v === undefined ? null : v]));
        const row = { id: `t${state.transfers.length + 1}`, createdAt: new Date(), playerInId: null, playerOutId: null, priceInUnits: null, priceOutUnits: null, ...nulls };
        state.transfers.push(row);
        return row;
      },
    },
    gameweek: {
      findFirst: async () => ({ id: 'G' }),
      findUniqueOrThrow: async () => gw,
      count: async () => (opts.everLocked ? 1 : 0),
    },
    fantasyCardUsage: { findMany: async () => (opts.cards ?? []).map((t) => ({ inventory: { definition: { type: t } } })) },
    captainSelection: { deleteMany: async ({ where }: any) => void (state.capDeletes ??= []).push(where) },
    player: { findFirst: async ({ where }: any) => players[where.id] ?? null },
    fantasySquadSlot: {
      delete: async ({ where }: any) => void (state.slots = state.slots.filter((s) => s.playerId !== where.teamId_playerId.playerId)),
      create: async ({ data }: any) => void state.slots.push(data),
    },
  };
  const prisma: any = { ...tx, $transaction: async (fn: any) => fn(tx) };
  return { svc: new TransfersService(prisma), state };
}
const key = (n: string) => `key-${n}-0000`;

describe('TransfersService.execute', () => {
  it('initial build is free and uncounted, debits budget at market price, writes a ledger row', async () => {
    const { svc, state } = world();
    const r = await svc.execute('L', 'U', { idempotencyKey: key('a'), playerInId: 'p1' });
    expect(r.replayed).toBe(false);
    expect(r.transfer).toMatchObject({ budgetBeforeUnits: 10_000, budgetAfterUnits: 9_000, consumesTransfer: false, isFree: true, penaltyPoints: 0 });
    expect(state.team.budgetUnits).toBe(9_000);
    expect(state.slots).toEqual([expect.objectContaining({ playerId: 'p1', slot: 'STARTER' })]);
  });

  it('replays an identical request without applying it twice; a different payload with the same key is rejected', async () => {
    const { svc, state } = world();
    await svc.execute('L', 'U', { idempotencyKey: key('a'), playerInId: 'p1' });
    const again = await svc.execute('L', 'U', { idempotencyKey: key('a'), playerInId: 'p1' });
    expect(again.replayed).toBe(true);
    expect(state.transfers).toHaveLength(1);
    expect(state.team.budgetUnits).toBe(9_000);
    await expect(svc.execute('L', 'U', { idempotencyKey: key('a'), playerInId: 'p2' })).rejects.toMatchObject({ code: 'IDEMPOTENCY_MISMATCH' });
  });

  it('after the first lock: first buy is free, the second pays the penalty; sells refund at current price', async () => {
    const { svc } = world({ everLocked: true, squad: [{ playerId: 'p2', slot: 'STARTER', assignedPosition: 'MID' }] });
    const first = await svc.execute('L', 'U', { idempotencyKey: key('1'), playerOutId: 'p2', playerInId: 'p1' });
    expect(first.transfer).toMatchObject({ consumesTransfer: true, isFree: true, penaltyPoints: 0, budgetDeltaUnits: 500 });
    const second = await svc.execute('L', 'U', { idempotencyKey: key('2'), playerOutId: 'p1', playerInId: 'p2' });
    expect(second.transfer).toMatchObject({ isFree: false, penaltyPoints: DEFAULT_RULE_CONFIG.transfers.extraTransferPenaltyPoints });
  });

  it('credits the player being sold before checking the budget', async () => {
    // 800 in the bank can't buy p2 (1,500), but selling p1 (1,000) first makes it 300 left: allowed.
    const { svc, state } = world({ everLocked: true, budget: 800, squad: [{ playerId: 'p1', slot: 'STARTER', assignedPosition: 'MID' }] });
    const r = await svc.execute('L', 'U', { idempotencyKey: key('r1'), playerOutId: 'p1', playerInId: 'p2' });
    expect(r.transfer).toMatchObject({ budgetBeforeUnits: 800, budgetAfterUnits: 300, budgetDeltaUnits: -500 });
    expect(state.team.budgetUnits).toBe(300);
    expect(state.slots).toEqual([expect.objectContaining({ playerId: 'p2' })]);
  });

  it('still rejects a replacement the sale cannot pay for, and changes nothing', async () => {
    // 400 + 1,000 sale = 1,400 < 1,500: short by 100 even after the sale.
    const { svc, state } = world({ everLocked: true, budget: 400, squad: [{ playerId: 'p1', slot: 'STARTER', assignedPosition: 'MID' }] });
    await expect(svc.execute('L', 'U', { idempotencyKey: key('r2'), playerOutId: 'p1', playerInId: 'p2' })).rejects.toMatchObject({ code: 'INSUFFICIENT_BUDGET', shortfallUnits: 100 });
    expect(state.team.budgetUnits).toBe(400);
    expect(state.slots).toEqual([expect.objectContaining({ playerId: 'p1' })]);
  });

  it('a pure sale consumes nothing', async () => {
    const { svc } = world({ everLocked: true, squad: [{ playerId: 'p1', slot: 'STARTER', assignedPosition: 'MID' }] });
    const r = await svc.execute('L', 'U', { idempotencyKey: key('s'), playerOutId: 'p1' });
    expect(r.transfer).toMatchObject({ consumesTransfer: false, penaltyPoints: 0, budgetAfterUnits: 11_000 });
  });

  it('rejects when over budget, ineligible, locked, or past the deadline - and changes nothing', async () => {
    const poor = world({ budget: 100 });
    await expect(poor.svc.execute('L', 'U', { idempotencyKey: key('b'), playerInId: 'p1' })).rejects.toMatchObject({ code: 'INSUFFICIENT_BUDGET' });
    expect(poor.state.transfers).toHaveLength(0);

    await expect(world().svc.execute('L', 'U', { idempotencyKey: key('c'), playerInId: 'p3' })).rejects.toMatchObject({ code: 'SQUAD_INVALID' });
    await expect(world({ locked: true }).svc.execute('L', 'U', { idempotencyKey: key('d'), playerInId: 'p1' })).rejects.toMatchObject({ code: 'MARKET_LOCKED' });
    await expect(world({ deadline: new Date(Date.now() - 1000) }).svc.execute('L', 'U', { idempotencyKey: key('e'), playerInId: 'p1' })).rejects.toMatchObject({ code: 'DEADLINE_PASSED' });
  });

  it('requires at least one player', async () => {
    await expect(world().svc.execute('L', 'U', { idempotencyKey: key('f') })).rejects.toMatchObject({ code: 'INVALID_TRANSFER' });
  });
});

describe('TransfersService with cards', () => {
  const owned = [{ playerId: 'p2', slot: 'STARTER', assignedPosition: 'MID' }];
  it.each(['WILDCARD', 'FREE_HIT'])('%s makes transfers free and uncounted even after the first lock', async (card) => {
    const { svc } = world({ everLocked: true, cards: [card], squad: owned });
    const a = await svc.execute('L', 'U', { idempotencyKey: key('w1'), playerOutId: 'p2', playerInId: 'p1' });
    const b = await svc.execute('L', 'U', { idempotencyKey: key('w2'), playerOutId: 'p1', playerInId: 'p2' });
    for (const r of [a, b]) expect(r.transfer).toMatchObject({ consumesTransfer: false, isFree: true, penaltyPoints: 0 });
  });
  it('Bench Boost / Triple Captain do not unlock transfers', async () => {
    const { svc } = world({ everLocked: true, cards: ['BENCH_BOOST', 'TRIPLE_CAPTAIN'], squad: owned });
    const r = await svc.execute('L', 'U', { idempotencyKey: key('x1'), playerOutId: 'p2', playerInId: 'p1' });
    expect(r.transfer.consumesTransfer).toBe(true);
  });
  it('wildcard still cannot exceed the budget', async () => {
    const { svc } = world({ everLocked: true, cards: ['WILDCARD'], budget: 100, squad: [] });
    await expect(svc.execute('L', 'U', { idempotencyKey: key('y'), playerInId: 'p2' })).rejects.toMatchObject({ code: 'INSUFFICIENT_BUDGET' });
  });
  it('selling the captain clears this gameweek\'s captain selection', async () => {
    const { svc, state } = world({ everLocked: true, squad: owned });
    await svc.execute('L', 'U', { idempotencyKey: key('c1'), playerOutId: 'p2' });
    expect(state.capDeletes).toEqual([{ teamId: 'T', gameweekId: 'G', playerId: 'p2' }]);
  });
});

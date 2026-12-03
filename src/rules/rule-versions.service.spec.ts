import { DEFAULT_RULE_CONFIG } from '../domain/rules/defaults';
import { snapshotHash } from '../domain/rules/resolve';
import { RuleVersionsService } from './rule-versions.service';

/** Minimal in-memory Prisma stand-in: enough to exercise publish/preview logic without Postgres. */
function fake() {
  const versions: any[] = [];
  const overrides: any[] = [];
  const tx: any = {
    $queryRaw: async () => [],
    globalRuleConfiguration: { findFirst: async () => ({ version: 1, snapshot: DEFAULT_RULE_CONFIG, isActive: true }) },
    ruleConfigurationVersion: {
      findFirst: async () => versions[versions.length - 1] ?? null,
      create: async ({ data }: any) => {
        const row = { id: `v${versions.length + 1}`, createdAt: new Date(), ...data };
        versions.push(row);
        return row;
      },
    },
    leagueRuleOverride: {
      findFirst: async () => overrides[overrides.length - 1] ?? null,
      create: async ({ data }: any) => (overrides.push(data), data),
    },
  };
  const prisma: any = { ...tx, $transaction: async (fn: any) => fn(tx) };
  const audits: any[] = [];
  const audit: any = { record: async (_tx: any, e: any) => void audits.push(e) };
  return { svc: new RuleVersionsService(prisma, audit), versions, overrides, audits };
}

describe('RuleVersionsService.publish', () => {
  it('stores override + resolved version with a matching hash and audits it', async () => {
    const { svc, versions, overrides, audits } = fake();
    const v = await svc.publish('L', 'U', { transfers: { freeTransfersPerGameweek: 2 } });
    expect(v.version).toBe(1);
    expect(v.resolved.transfers.freeTransfersPerGameweek).toBe(2);
    expect(versions[0].snapshotHash).toBe(snapshotHash(v.resolved));
    expect(svc.verifyIntegrity(versions[0])).toBe(true);
    expect(overrides).toHaveLength(1);
    expect(audits[0].action).toBe('rules.published');
  });
  it('increments versions and refuses a no-op republish', async () => {
    const { svc } = fake();
    await svc.publish('L', 'U', { transfers: { freeTransfersPerGameweek: 2 } });
    const v2 = await svc.publish('L', 'U', { transfers: { freeTransfersPerGameweek: 3 } });
    expect(v2.version).toBe(2);
    await expect(svc.publish('L', 'U', { transfers: { freeTransfersPerGameweek: 3 } })).rejects.toMatchObject({ code: 'NO_CHANGE' });
  });
  it('rejects unknown keys and invalid resolved configs without writing anything', async () => {
    const { svc, versions } = fake();
    await expect(svc.publish('L', 'U', { nonsense: 1 })).rejects.toMatchObject({ code: 'RULE_CONFIG_INVALID' });
    await expect(svc.publish('L', 'U', { market: { minPriceUnits: 999999 } })).rejects.toMatchObject({ code: 'RULE_CONFIG_INVALID' });
    expect(versions).toHaveLength(0);
  });
  it('preview resolves without persisting', async () => {
    const { svc, versions } = fake();
    const p = await svc.preview({ captain: { captainMultiplierBp: 25_000 } });
    expect(p.resolved.captain.captainMultiplierBp).toBe(25_000);
    expect(versions).toHaveLength(0);
  });
  it('detects tampered stored snapshots', () => {
    const { svc } = fake();
    expect(svc.verifyIntegrity({ resolved: { ...DEFAULT_RULE_CONFIG, budget: { initialBudgetUnits: 1 } }, snapshotHash: snapshotHash(DEFAULT_RULE_CONFIG) })).toBe(false);
  });
});

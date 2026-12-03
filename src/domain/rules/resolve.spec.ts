import { DEFAULT_RULE_CONFIG } from './defaults';
import { RuleConfigValidationError, resolveRuleConfig, snapshotHash, validateRuleConfig } from './resolve';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe('rule configuration', () => {
  it('global defaults are themselves valid', () => {
    expect(() => validateRuleConfig(DEFAULT_RULE_CONFIG)).not.toThrow();
  });

  it('no override resolves to the defaults, deterministically', () => {
    expect(resolveRuleConfig(DEFAULT_RULE_CONFIG)).toEqual(DEFAULT_RULE_CONFIG);
    expect(snapshotHash(resolveRuleConfig(DEFAULT_RULE_CONFIG, {}))).toBe(snapshotHash(DEFAULT_RULE_CONFIG));
  });

  it('a partial override changes only what it names', () => {
    const r = resolveRuleConfig(DEFAULT_RULE_CONFIG, { scoring: { save: 100 } });
    expect(r.scoring.save).toBe(100);
    expect(r.scoring.goal).toEqual(DEFAULT_RULE_CONFIG.scoring.goal);
    expect(r.budget).toEqual(DEFAULT_RULE_CONFIG.budget);
    expect(DEFAULT_RULE_CONFIG.scoring.save).toBe(50); // input not mutated
  });

  it('budget is creator-configurable (not fixed at 50/100)', () => {
    expect(resolveRuleConfig(DEFAULT_RULE_CONFIG, { budget: { initialBudgetUnits: 7_500 } }).budget.initialBudgetUnits).toBe(7_500);
  });

  it.each([
    ['negative budget', { budget: { initialBudgetUnits: -1 } }],
    ['unknown key', { budget: { startingCash: 5 } }],
    ['float budget', { budget: { initialBudgetUnits: 10.5 } }],
    ['negative free transfers', { transfers: { freeTransfersPerGameweek: -1 } }],
    ['positive penalty value', { scoring: { yellowCard: 100 } }],
    ['negative reward value', { scoring: { assist: -1 } }],
    ['adjustment above bounds', { market: { priceAdjustmentBp: 9_999 } }],
    ['self-incompatible card pair', { cards: { incompatiblePairs: [['WILDCARD', 'WILDCARD']] } }],
  ])('rejects %s', (_n, o) => {
    expect(() => resolveRuleConfig(DEFAULT_RULE_CONFIG, o)).toThrow(RuleConfigValidationError);
  });

  it('rejects positional minimums that 5 starters cannot satisfy', () => {
    const o = { formation: { positionConstraints: { enabled: true, starters: { GK: { min: 2 }, DEF: { min: 2 }, MID: { min: 2 } } } } };
    expect(() => resolveRuleConfig(DEFAULT_RULE_CONFIG, o)).toThrow(/minimums sum to 6/);
  });

  it('rejects min > max and maxima that cannot fill the formation', () => {
    expect(() => resolveRuleConfig(DEFAULT_RULE_CONFIG, { formation: { positionConstraints: { starters: { GK: { min: 3, max: 1 } } } } })).toThrow(/min \(3\) > max \(1\)/);
    const tight = { GK: { max: 1 }, DEF: { max: 1 }, MID: { max: 1 }, ST: { max: 1 } };
    expect(() => resolveRuleConfig(DEFAULT_RULE_CONFIG, { formation: { positionConstraints: { starters: tight } } })).toThrow(/too few to fill/);
  });

  it('validates the RESOLVED config, not just the override', () => {
    // each field is individually legal, but together the budget cannot buy a squad
    expect(() => resolveRuleConfig(DEFAULT_RULE_CONFIG, { budget: { initialBudgetUnits: 100 } })).toThrow(/cannot afford/);
  });

  it('rejects inconsistent deadlines', () => {
    expect(() => resolveRuleConfig(DEFAULT_RULE_CONFIG, { deadlines: { captainLockMinutesBeforeFirstMatch: 120 } })).toThrow(/captain lock/);
  });

  it('snapshot hash is key-order independent and change-sensitive', () => {
    const a = clone(DEFAULT_RULE_CONFIG);
    const reordered = Object.fromEntries(Object.entries(a).reverse()) as typeof a;
    expect(snapshotHash(reordered)).toBe(snapshotHash(a));
    expect(snapshotHash(resolveRuleConfig(a, { scoring: { assist: 400 } }))).not.toBe(snapshotHash(a));
  });
});

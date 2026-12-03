import { DEFAULT_RULE_CONFIG } from '../rules/defaults';
import { RuleConfig } from '../rules/schema';
import { assertCardActivatable, grantsUnlimitedTransfers } from './activation';

const rules = (patch: Partial<RuleConfig['cards']> = {}): RuleConfig => ({ ...DEFAULT_RULE_CONFIG, cards: { ...DEFAULT_RULE_CONFIG.cards, ...patch } });

describe('assertCardActivatable', () => {
  it('allows a first card', () => expect(() => assertCardActivatable('WILDCARD', [], rules())).not.toThrow());
  it('respects the per-gameweek limit', () => {
    expect(() => assertCardActivatable('BENCH_BOOST', ['WILDCARD'], rules())).toThrow(expect.objectContaining({ code: 'CARD_LIMIT' }));
    expect(() => assertCardActivatable('BENCH_BOOST', ['WILDCARD'], rules({ maxActivePerGameweek: 2 }))).not.toThrow();
  });
  it('rejects a disabled card and a repeat of the same card', () => {
    const off = rules({ enabled: { ...DEFAULT_RULE_CONFIG.cards.enabled, FREE_HIT: false } });
    expect(() => assertCardActivatable('FREE_HIT', [], off)).toThrow(expect.objectContaining({ code: 'CARD_DISABLED' }));
    expect(() => assertCardActivatable('WILDCARD', ['WILDCARD'], rules({ maxActivePerGameweek: 4 }))).toThrow(expect.objectContaining({ code: 'CARD_ALREADY_ACTIVE' }));
  });
  it('honours incompatible pairs in either order', () => {
    const r = rules({ maxActivePerGameweek: 4, incompatiblePairs: [['WILDCARD', 'FREE_HIT']] });
    expect(() => assertCardActivatable('FREE_HIT', ['WILDCARD'], r)).toThrow(expect.objectContaining({ code: 'CARD_INCOMPATIBLE' }));
    expect(() => assertCardActivatable('WILDCARD', ['FREE_HIT'], r)).toThrow(expect.objectContaining({ code: 'CARD_INCOMPATIBLE' }));
    expect(() => assertCardActivatable('BENCH_BOOST', ['FREE_HIT'], r)).not.toThrow();
  });
});

describe('grantsUnlimitedTransfers', () => {
  it('only Wildcard and Free Hit', () => {
    expect(grantsUnlimitedTransfers(['WILDCARD'])).toBe(true);
    expect(grantsUnlimitedTransfers(['FREE_HIT'])).toBe(true);
    expect(grantsUnlimitedTransfers(['BENCH_BOOST', 'TRIPLE_CAPTAIN'])).toBe(false);
    expect(grantsUnlimitedTransfers([])).toBe(false);
  });
});

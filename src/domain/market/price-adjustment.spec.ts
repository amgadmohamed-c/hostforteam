import { DEFAULT_RULE_CONFIG } from '../rules/defaults';
import { proposePriceChange } from './price-adjustment';

const m = DEFAULT_RULE_CONFIG.market; // 3% move, cap 5%, thresholds 600 / 200, price 1000..4000
describe('proposePriceChange', () => {
  it('rises by priceAdjustmentBp when the average is at or above the upper threshold', () => {
    expect(proposePriceChange(2000, 1200, 2, m)).toMatchObject({ direction: 'RISE', newPriceUnits: 2060 }); // avg 600
  });
  it('falls when at or below the lower threshold', () => {
    expect(proposePriceChange(2000, 400, 2, m)).toMatchObject({ direction: 'FALL', newPriceUnits: 1940 }); // avg 200
  });
  it('stays put between thresholds or with no matches', () => {
    expect(proposePriceChange(2000, 800, 2, m)).toBeNull();
    expect(proposePriceChange(2000, 0, 0, m)).toBeNull();
  });
  it('caps the move at maxSingleAdjustmentBp', () => {
    const wide = { ...m, priceAdjustmentBp: 2000, maxSingleAdjustmentBp: 500 };
    expect(proposePriceChange(2000, 6000, 1, wide)?.newPriceUnits).toBe(2100);
  });
  it('clamps to min and max price', () => {
    expect(proposePriceChange(3990, 6000, 1, m)?.newPriceUnits).toBe(4000);
    expect(proposePriceChange(1010, 0, 1, m)?.newPriceUnits).toBe(1000);
    expect(proposePriceChange(4000, 6000, 1, m)).toBeNull();
    expect(proposePriceChange(1000, 0, 1, m)).toBeNull();
  });
  it('never moves a price the wrong way because of a clamp', () => {
    expect(proposePriceChange(5000, 6000, 1, m)).toBeNull(); // above max and rising: leave alone
    expect(proposePriceChange(5000, 0, 1, m)?.newPriceUnits).toBe(4000); // above max and falling: league bounds win
  });
  it('rounds half away from zero and drops moves that round to nothing', () => {
    expect(proposePriceChange(50, 6000, 1, { ...m, minPriceUnits: 1, maxPriceUnits: 100000 })?.newPriceUnits).toBe(52); // 1.5 -> 2
    expect(proposePriceChange(10, 6000, 1, { ...m, minPriceUnits: 1, maxPriceUnits: 100000 })).toBeNull(); // 0.3 -> 0
  });
  it('is deterministic', () => {
    expect(proposePriceChange(2000, 1200, 2, m)).toEqual(proposePriceChange(2000, 1200, 2, m));
  });
});

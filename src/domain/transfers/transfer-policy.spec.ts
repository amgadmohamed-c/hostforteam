import { InsufficientBudgetError, TransferInput, computeTransfer } from './transfer-policy';

const base: TransferInput = {
  budgetUnits: 1_000, playerInPriceUnits: 1_500, playerOutPriceUnits: 700,
  transfersAlreadyConsumed: 0, freeTransfers: 1, extraTransferPenaltyPoints: 4, unlimited: false,
};

describe('transfer policy', () => {
  it('first replacement is free; budget moves by sale minus purchase', () => {
    const r = computeTransfer(base);
    expect(r).toMatchObject({ budgetAfterUnits: 200, budgetDeltaUnits: -800, isFree: true, penaltyPoints: 0, consumesTransfer: true });
  });

  it('second transfer in the same gameweek costs the configured penalty', () => {
    expect(computeTransfer({ ...base, transfersAlreadyConsumed: 1 })).toMatchObject({ isFree: false, penaltyPoints: 4 });
    expect(computeTransfer({ ...base, transfersAlreadyConsumed: 1, extraTransferPenaltyPoints: 8 }).penaltyPoints).toBe(8);
  });

  it('wildcard / initial build: unlimited, never penalised, not counted', () => {
    const r = computeTransfer({ ...base, transfersAlreadyConsumed: 9, unlimited: true });
    expect(r).toMatchObject({ isFree: true, penaltyPoints: 0, consumesTransfer: false });
  });

  it('a pure sale consumes no transfer and refunds budget', () => {
    const r = computeTransfer({ ...base, playerInPriceUnits: null, transfersAlreadyConsumed: 5 });
    expect(r).toMatchObject({ budgetAfterUnits: 1_700, consumesTransfer: false, penaltyPoints: 0 });
  });

  it('rejects overspend by exact shortfall, with no result', () => {
    expect(() => computeTransfer({ ...base, playerInPriceUnits: 2_000 })).toThrow(InsufficientBudgetError);
    try { computeTransfer({ ...base, playerInPriceUnits: 2_000 }); } catch (e) { expect((e as InsufficientBudgetError).shortfallUnits).toBe(300); }
  });

  it('allows spending the budget to exactly zero', () => {
    expect(computeTransfer({ ...base, playerInPriceUnits: 1_700 }).budgetAfterUnits).toBe(0);
  });

  it('accepts fractional player prices', () => {
    const r = computeTransfer({ ...base, playerInPriceUnits: 10.5 });
    expect(r).toMatchObject({ budgetAfterUnits: 1_689.5, budgetDeltaUnits: 689.5 });
  });

  it('rejects negatives and non-finite money', () => {
    expect(() => computeTransfer({ ...base, budgetUnits: -1 })).toThrow();
    expect(() => computeTransfer({ ...base, playerInPriceUnits: Number.NaN })).toThrow();
    expect(() => computeTransfer({ ...base, playerInPriceUnits: null, playerOutPriceUnits: null })).toThrow();
  });
});

import { DomainError } from '../errors';

/**
 * TRANSFER POLICY (documented, single source of truth):
 *  - Replacing (out + in)            -> consumes 1 transfer.
 *  - Buying into an empty slot (in)  -> consumes 1 transfer.
 *  - Selling without replacement     -> consumes 0 (and refunds at current market price).
 *  - Initial squad building (before the first lock), Wildcard, Free Hit
 *    -> caller passes `unlimited: true`: never penalised, not counted.
 *  - Past the free allowance each consuming transfer costs the configured penalty.
 * Prices passed in are the CURRENT market prices at execution; the caller
 * persists them on the Transfer row so history is never recomputed.
 */
export interface TransferInput {
  budgetUnits: number;
  playerInPriceUnits: number | null;
  playerOutPriceUnits: number | null;
  transfersAlreadyConsumed: number;
  freeTransfers: number;
  extraTransferPenaltyPoints: number;
  unlimited: boolean;
}

export interface TransferResult {
  budgetBeforeUnits: number;
  budgetAfterUnits: number;
  budgetDeltaUnits: number;
  consumesTransfer: boolean;
  isFree: boolean;
  penaltyPoints: number;
}

export class InsufficientBudgetError extends DomainError {
  constructor(public readonly shortfallUnits: number) {
    super('INSUFFICIENT_BUDGET', `Budget short by ${shortfallUnits} units`, 422, { shortfallUnits });
  }
}

const isNonNegInt = (n: number) => Number.isInteger(n) && n >= 0;

export function computeTransfer(i: TransferInput): TransferResult {
  const nums = [i.budgetUnits, i.transfersAlreadyConsumed, i.freeTransfers, i.extraTransferPenaltyPoints];
  if (!nums.every(isNonNegInt)) throw new DomainError('INVALID_TRANSFER_INPUT', 'budget/allowance values must be non-negative integers');
  if (i.playerInPriceUnits === null && i.playerOutPriceUnits === null)
    throw new DomainError('INVALID_TRANSFER_INPUT', 'a transfer needs a player in or out');
  for (const p of [i.playerInPriceUnits, i.playerOutPriceUnits])
    if (p !== null && !isNonNegInt(p)) throw new DomainError('INVALID_TRANSFER_INPUT', 'prices must be non-negative integer units');

  const delta = (i.playerOutPriceUnits ?? 0) - (i.playerInPriceUnits ?? 0);
  const after = i.budgetUnits + delta;
  if (after < 0) throw new InsufficientBudgetError(-after);

  const buys = i.playerInPriceUnits !== null;
  const isFree = !buys || i.unlimited || i.transfersAlreadyConsumed < i.freeTransfers;
  return {
    budgetBeforeUnits: i.budgetUnits,
    budgetAfterUnits: after,
    budgetDeltaUnits: delta,
    consumesTransfer: buys && !i.unlimited,
    isFree,
    penaltyPoints: isFree ? 0 : i.extraTransferPenaltyPoints,
  };
}

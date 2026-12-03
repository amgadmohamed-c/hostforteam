import { DomainError } from '../errors';

export const POSITION_VALUES = ['GK', 'DEF', 'MID', 'ST'] as const;
export type Pos = (typeof POSITION_VALUES)[number];

/** Ratings are integer hundredths on a 0-10 scale (market thresholds use the same unit). */
export const RATING_MIN = 0;
export const RATING_MAX = 1000;
/** Sanity cap only; league-specific price bounds come from the resolved rule config at market time (Phase 4/8). */
export const PRICE_MAX_UNITS = 10_000 * 100;

export function assertPlayerNumbers(ratingCenti: number, priceUnits: number): void {
  if (!Number.isInteger(ratingCenti) || ratingCenti < RATING_MIN || ratingCenti > RATING_MAX) {
    throw new DomainError('INVALID_RATING', `ratingCenti must be an integer in ${RATING_MIN}..${RATING_MAX}`, 422);
  }
  if (!Number.isInteger(priceUnits) || priceUnits < 0 || priceUnits > PRICE_MAX_UNITS) {
    throw new DomainError('INVALID_PRICE', `priceUnits must be an integer in 0..${PRICE_MAX_UNITS}`, 422);
  }
}

export function assertPositions(primary: Pos, secondary?: Pos | null): void {
  if (secondary && secondary === primary) {
    throw new DomainError('INVALID_POSITIONS', 'Secondary position must differ from the primary position', 422);
  }
}

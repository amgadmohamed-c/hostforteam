import { RuleConfig } from '../rules/schema';

export interface PriceProposal {
  oldPriceUnits: number;
  newPriceUnits: number;
  direction: 'RISE' | 'FALL';
  avgBaseCentipoints: number;
  matchesPlayed: number;
}

const BP = 10_000;
/** Integer round-half-away-from-zero of n * bp / 10000 (n >= 0). */
const bpOf = (n: number, bp: number): number => Math.floor((n * bp * 2 + BP) / (2 * BP));

/**
 * Pure market rule. Average base centipoints per match in the period vs the league thresholds:
 *   avg >= upper -> rise, avg <= lower -> fall, between -> unchanged. No matches -> unchanged.
 * Move = priceAdjustmentBp of the current price, capped at maxSingleAdjustmentBp, result clamped to
 * [minPrice, maxPrice]. Returns null when nothing changes (including a move that rounds to zero).
 */
export function proposePriceChange(
  priceUnits: number,
  totalBaseCentipoints: number,
  matchesPlayed: number,
  m: RuleConfig['market'],
): PriceProposal | null {
  if (matchesPlayed <= 0) return null;
  const avg = totalBaseCentipoints / matchesPlayed;
  const direction = avg >= m.upperThresholdCentipoints ? 'RISE' : avg <= m.lowerThresholdCentipoints ? 'FALL' : null;
  if (!direction) return null;
  const move = Math.min(bpOf(priceUnits, m.priceAdjustmentBp), bpOf(priceUnits, m.maxSingleAdjustmentBp));
  const raw = direction === 'RISE' ? priceUnits + move : priceUnits - move;
  const next = Math.min(m.maxPriceUnits, Math.max(m.minPriceUnits, raw));
  if (next === priceUnits) return null;
  // a clamp must never push a price the wrong way (e.g. price above max falling is fine, rising is not)
  if (direction === 'RISE' && next < priceUnits) return null;
  if (direction === 'FALL' && next > priceUnits) return null;
  return { oldPriceUnits: priceUnits, newPriceUnits: next, direction, avgBaseCentipoints: Math.round(avg), matchesPlayed };
}

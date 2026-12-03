import { CardType } from '../common';
import { DomainError } from '../errors';
import { RuleConfig } from '../rules/schema';

/**
 * Can `card` join `alreadyActive` (cards active for this team in this gameweek)?
 * Throws a DomainError naming the first rule broken.
 */
export function assertCardActivatable(card: CardType, alreadyActive: readonly CardType[], rules: RuleConfig): void {
  const c = rules.cards;
  if (!c.enabled[card]) throw new DomainError('CARD_DISABLED', `${card} is not enabled in this league`, 422);
  if (alreadyActive.includes(card)) throw new DomainError('CARD_ALREADY_ACTIVE', `${card} is already active this gameweek`, 409);
  if (alreadyActive.length >= c.maxActivePerGameweek)
    throw new DomainError('CARD_LIMIT', `At most ${c.maxActivePerGameweek} card(s) per gameweek`, 409);
  for (const other of alreadyActive) {
    if (c.incompatiblePairs.some(([a, b]) => (a === card && b === other) || (a === other && b === card)))
      throw new DomainError('CARD_INCOMPATIBLE', `${card} cannot be combined with ${other}`, 409);
  }
}

/** Transfers are unlimited and penalty-free while either of these is active. */
export const UNLIMITED_TRANSFER_CARDS: readonly CardType[] = ['WILDCARD', 'FREE_HIT'];
export const grantsUnlimitedTransfers = (active: readonly CardType[]): boolean => active.some((c) => UNLIMITED_TRANSFER_CARDS.includes(c));

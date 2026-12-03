import { Position } from '../common';
import { DomainError } from '../errors';
import { RuleConfig } from '../rules/schema';
import { SquadMember, validateSquad } from '../squad/validate-squad';

export interface IncomingPlayer {
  playerId: string;
  primaryPosition: Position;
  secondaryPosition: Position | null;
  eligible: boolean;
}
export interface TransferOp {
  playerOutId?: string;
  playerIn?: IncomingPlayer;
  /** buy only: defaults to STARTER while there is room, then SUBSTITUTE. Replacements inherit the outgoing slot. */
  slot?: 'STARTER' | 'SUBSTITUTE';
  assignedPosition?: Position;
}

/**
 * Pure: returns the squad after the transfer, or throws.
 * Partial squads are legal (initial build); they only have to stay completable, so
 * `requireComplete` is deliberately NOT set here. Only the INCOMING player's eligibility is checked:
 * players already owned may have become ineligible/archived since and must still be sellable.
 */
export function applyTransfer(current: readonly SquadMember[], op: TransferOp, rules: RuleConfig): SquadMember[] {
  if (!op.playerOutId && !op.playerIn) throw new DomainError('INVALID_TRANSFER', 'A transfer needs a player in, a player out, or both', 422);
  if (op.playerOutId && op.playerIn && op.playerOutId === op.playerIn.playerId)
    throw new DomainError('INVALID_TRANSFER', 'Player in and out must be different players', 422);

  const out = op.playerOutId ? current.find((m) => m.playerId === op.playerOutId) : undefined;
  if (op.playerOutId && !out) throw new DomainError('PLAYER_OUT_NOT_IN_SQUAD', 'The player to sell is not in your squad', 422);
  if (op.playerIn && current.some((m) => m.playerId === op.playerIn!.playerId))
    throw new DomainError('PLAYER_ALREADY_IN_SQUAD', 'That player is already in your squad', 409);

  const kept = current.filter((m) => m.playerId !== op.playerOutId);
  let next: SquadMember[] = kept.map((m) => ({ ...m }));

  if (op.playerIn) {
    const p = op.playerIn;
    let slot = out?.slot ?? op.slot;
    if (!slot) {
      const starters = kept.filter((m) => m.slot === 'STARTER').length;
      const subs = kept.filter((m) => m.slot === 'SUBSTITUTE').length;
      if (starters < rules.formation.startersCount) slot = 'STARTER';
      else if (subs < rules.formation.maxSubstitutes) slot = 'SUBSTITUTE';
      else throw new DomainError('SQUAD_FULL', 'Your squad is full; sell a player first', 422);
    }
    if (out && op.slot && op.slot !== out.slot)
      throw new DomainError('INVALID_TRANSFER', 'A replacement takes the outgoing player\'s slot; omit "slot"', 422);
    const assigned =
      op.assignedPosition ?? (out && (p.primaryPosition === out.assignedPosition || p.secondaryPosition === out.assignedPosition) ? out.assignedPosition : p.primaryPosition);
    next = [...next, { playerId: p.playerId, slot, assignedPosition: assigned, primaryPosition: p.primaryPosition, secondaryPosition: p.secondaryPosition, eligible: p.eligible }];
  }

  const violations = validateSquad(next, rules);
  if (violations.length) {
    throw new DomainError('SQUAD_INVALID', violations.map((v) => v.message).join('; '), 422, violations);
  }
  return next;
}

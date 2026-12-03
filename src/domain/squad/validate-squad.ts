import { POSITIONS, Position } from '../common';
import { RuleConfig } from '../rules/schema';

export interface SquadMember {
  playerId: string;
  slot: 'STARTER' | 'SUBSTITUTE';
  /** Position this player occupies in the formation (must be primary or secondary). */
  assignedPosition: Position;
  primaryPosition: Position;
  secondaryPosition?: Position | null;
  eligible: boolean;
}

export interface SquadViolation {
  code:
    | 'DUPLICATE_PLAYER'
    | 'TOO_MANY_STARTERS'
    | 'INCOMPLETE_STARTERS'
    | 'TOO_MANY_SUBSTITUTES'
    | 'PLAYER_NOT_ELIGIBLE'
    | 'INVALID_ASSIGNED_POSITION'
    | 'POSITION_MAX_EXCEEDED'
    | 'POSITION_MIN_UNSATISFIED'
    | 'POSITION_MIN_UNREACHABLE';
  message: string;
  playerId?: string;
}

/**
 * Pure formation validation, run on purchase, sale, substitution and
 * finalization. `requireComplete` = a finalized squad (exactly 5 starters, all
 * minimums met); partial squads only need to remain *completable*.
 */
export function validateSquad(
  members: readonly SquadMember[],
  rules: RuleConfig,
  opts: { requireComplete?: boolean } = {},
): SquadViolation[] {
  const v: SquadViolation[] = [];
  const f = rules.formation;

  const seen = new Set<string>();
  for (const m of members) {
    if (seen.has(m.playerId)) v.push({ code: 'DUPLICATE_PLAYER', message: 'player selected more than once', playerId: m.playerId });
    seen.add(m.playerId);
    if (!m.eligible) v.push({ code: 'PLAYER_NOT_ELIGIBLE', message: 'player is not eligible', playerId: m.playerId });
    if (m.assignedPosition !== m.primaryPosition && m.assignedPosition !== m.secondaryPosition)
      v.push({ code: 'INVALID_ASSIGNED_POSITION', message: `cannot play as ${m.assignedPosition}`, playerId: m.playerId });
  }

  const starters = members.filter((m) => m.slot === 'STARTER');
  const subs = members.filter((m) => m.slot === 'SUBSTITUTE');
  if (starters.length > f.startersCount) v.push({ code: 'TOO_MANY_STARTERS', message: `max ${f.startersCount} starters` });
  if (opts.requireComplete && starters.length < f.startersCount)
    v.push({ code: 'INCOMPLETE_STARTERS', message: `need exactly ${f.startersCount} starters` });
  if (subs.length > f.maxSubstitutes) v.push({ code: 'TOO_MANY_SUBSTITUTES', message: `max ${f.maxSubstitutes} substitute(s)` });

  if (f.positionConstraints.enabled) {
    const counts: Record<Position, number> = { GK: 0, DEF: 0, MID: 0, ST: 0 };
    for (const s of starters) counts[s.assignedPosition]++;
    let deficit = 0;
    for (const p of POSITIONS) {
      const { min, max } = f.positionConstraints.starters[p];
      if (counts[p] > max) v.push({ code: 'POSITION_MAX_EXCEEDED', message: `${p}: ${counts[p]} starters, max ${max}` });
      const short = Math.max(0, min - counts[p]);
      deficit += short;
      if (opts.requireComplete && short > 0) v.push({ code: 'POSITION_MIN_UNSATISFIED', message: `${p}: ${counts[p]} starters, min ${min}` });
    }
    const openSlots = Math.max(0, f.startersCount - starters.length);
    if (!opts.requireComplete && deficit > openSlots)
      v.push({ code: 'POSITION_MIN_UNREACHABLE', message: `remaining ${openSlots} slot(s) cannot satisfy positional minimums` });
  }
  return v;
}

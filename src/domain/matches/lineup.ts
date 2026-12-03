import { DomainError } from '../errors';
import { PlayerMatchStats } from '../scoring/engine';

export interface SideLineup {
  starters: readonly string[];
  substitute?: string | null;
}
export interface LineupRules {
  startersCount: number;
  maxSubstitutes: number;
}

/**
 * Pure lineup check for a five-a-side match. A player may appear once in the whole match
 * (the DB also enforces UNIQUE(matchId, playerId) and one substitute per side).
 */
export function validateLineups(a: SideLineup, b: SideLineup, rules: LineupRules): void {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const [name, side] of [['A', a], ['B', b]] as const) {
    if (side.starters.length !== rules.startersCount) problems.push(`side ${name} needs exactly ${rules.startersCount} starters (got ${side.starters.length})`);
    const subs = side.substitute ? 1 : 0;
    if (subs > rules.maxSubstitutes) problems.push(`side ${name}: at most ${rules.maxSubstitutes} substitute(s)`);
    for (const id of [...side.starters, ...(side.substitute ? [side.substitute] : [])]) {
      if (seen.has(id)) problems.push(`player ${id} appears more than once in this match`);
      seen.add(id);
    }
  }
  if (problems.length) throw new DomainError('LINEUP_INVALID', problems.join('; '), 422, { problems });
}

/** Internal consistency of one player's stat line. Throws STATS_INCONSISTENT with every problem found. */
export function assertStatsConsistent(s: PlayerMatchStats, lineupRole: 'STARTER' | 'SUBSTITUTE'): void {
  const p: string[] = [];
  const played = s.minutesPlayed > 0;
  if (s.started !== (lineupRole === 'STARTER')) p.push(`started must be ${lineupRole === 'STARTER'} for a ${lineupRole.toLowerCase()}`);
  if (s.started && !played) p.push('a starter must have played minutes');
  if (!played) {
    const counted = [s.goals, s.assists, s.saves, s.penaltiesSaved, s.goalsConceded, s.defensiveContributions, s.yellowCards, s.redCards, s.ownGoals];
    if (counted.some((n) => n !== 0) || s.cleanSheet) p.push('a player with 0 minutes cannot have match events');
  }
  if (s.cleanSheet && s.goalsConceded > 0) p.push('clean sheet is impossible with goals conceded');
  if (s.yellowCards > 2) p.push('at most 2 yellow cards');
  if (s.redCards > 1) p.push('at most 1 red card');
  if (s.penaltiesSaved > s.saves) p.push('penalties saved cannot exceed saves');
  if (p.length) throw new DomainError('STATS_INCONSISTENT', p.join('; '), 422, { problems: p });
}

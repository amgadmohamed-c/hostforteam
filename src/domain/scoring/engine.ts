import { BP, CENTIPOINTS_PER_POINT, CardType, Position } from '../common';
import { DomainError } from '../errors';
import { RuleConfig } from '../rules/schema';

/**
 * PRECISION POLICY
 *  - All points are integer centipoints (1 point = 100).
 *  - Multipliers are integer basis points (10000 = x1).
 *  - Rounding happens ONCE per player, after the final multiplier, using
 *    round-half-away-from-zero on integer arithmetic (no floats anywhere).
 *
 * ORDER OF OPERATIONS (per fantasy player)
 *  1. base  = sum of statistical components (position-aware, from the resolved rule version)
 *  2. bench = substitute counts only if Bench Boost is active, else 0
 *  3. captain effect (replaces, never adds to, the base):
 *       not captain                      -> x1
 *       captain, someone else's identity -> captainMultiplier (Triple Captain: tripleMultiplier)
 *       captain, manager's OWN identity  -> selfCaptainMultiplier (default x0.5), NO normal bonus
 *         + Triple Captain, policy STACK     -> self x triple (penalty preserved: 0.5 x 3 = 1.5)
 *         + Triple Captain, policy NO_EFFECT -> self only
 *  4. round once
 *  5. team total = sum(players) - transfer penalty (penalties are never multiplied)
 */
export interface PlayerMatchStats {
  minutesPlayed: number;
  started: boolean;
  goals: number;
  assists: number;
  cleanSheet: boolean;
  saves: number;
  penaltiesSaved: number;
  goalsConceded: number;
  defensiveContributions: number;
  yellowCards: number;
  redCards: number;
  ownGoals: number;
}

export interface ScoreComponent {
  key: string;
  quantity: number;
  unitCentipoints: number;
  totalCentipoints: number;
}
export interface PlayerScoreBreakdown {
  components: ScoreComponent[];
  baseCentipoints: number;
}

const COUNT_FIELDS = ['minutesPlayed', 'goals', 'assists', 'saves', 'penaltiesSaved', 'goalsConceded', 'defensiveContributions', 'yellowCards', 'redCards', 'ownGoals'] as const;

export function scorePlayer(position: Position, stats: PlayerMatchStats, s: RuleConfig['scoring']): PlayerScoreBreakdown {
  for (const f of COUNT_FIELDS)
    if (!Number.isInteger(stats[f]) || stats[f] < 0) throw new DomainError('INVALID_STATS', `${f} must be a non-negative integer`);

  const components: ScoreComponent[] = [];
  const add = (key: string, quantity: number, unit: number) => {
    if (quantity !== 0 && unit !== 0) components.push({ key, quantity, unitCentipoints: unit, totalCentipoints: quantity * unit });
  };
  const played = stats.minutesPlayed > 0;

  if (played) {
    if (stats.started) add('appearance', 1, s.appearance);
    else add('substituteAppearance', 1, s.substituteAppearance);
    add('goalsConceded', stats.goalsConceded, s.goalConceded[position]);
    if (stats.cleanSheet) add('cleanSheet', 1, s.cleanSheet[position]);
  }
  add('goals', stats.goals, s.goal[position]);
  add('assists', stats.assists, s.assist);
  add('saves', stats.saves, s.save);
  add('penaltiesSaved', stats.penaltiesSaved, s.penaltySaved);
  add('defensiveContributions', stats.defensiveContributions, s.defensiveContribution);
  add('yellowCards', stats.yellowCards, s.yellowCard);
  add('redCards', stats.redCards, s.redCard);
  add('ownGoals', stats.ownGoals, s.ownGoal);

  return { components, baseCentipoints: components.reduce((a, c) => a + c.totalCentipoints, 0) };
}

/** Round-half-away-from-zero of (n * bp / BP), integer-only. */
export function applyMultiplier(n: number, bp: number): number {
  const x = n * bp;
  const q = Math.floor((Math.abs(x) * 2 + BP) / (2 * BP));
  return x < 0 ? -q : q;
}

export type CaptainRule = 'NONE' | 'CAPTAIN' | 'TRIPLE_CAPTAIN' | 'SELF_CAPTAIN' | 'SELF_CAPTAIN_TRIPLE';

export interface TeamPlayerInput {
  playerId: string;
  slot: 'STARTER' | 'SUBSTITUTE';
  baseCentipoints: number;
  /** Verified account link of this real player; null if none. Never derived from names. */
  linkedUserId: string | null;
}
export interface TeamScoreInput {
  ownerUserId: string;
  captainPlayerId: string | null;
  players: readonly TeamPlayerInput[];
  activeCards: readonly CardType[];
  rules: RuleConfig;
  transferPenaltyPoints: number;
}
export interface TeamPlayerResult {
  playerId: string;
  slot: 'STARTER' | 'SUBSTITUTE';
  baseCentipoints: number;
  captainRule: CaptainRule;
  multiplierBp: number;
  countedCentipoints: number;
  counted: boolean;
}
export interface TeamScoreResult {
  players: TeamPlayerResult[];
  playersCentipoints: number;
  transferPenaltyCentipoints: number;
  totalCentipoints: number;
}

export function computeTeamScore(input: TeamScoreInput): TeamScoreResult {
  const { rules, activeCards } = input;
  const active = new Set(activeCards);
  for (const c of active)
    if (!rules.cards.enabled[c]) throw new DomainError('CARD_DISABLED', `card ${c} is not enabled in this league`);
  if (active.has('TRIPLE_CAPTAIN') && input.captainPlayerId === null)
    throw new DomainError('CAPTAIN_REQUIRED', 'Triple Captain requires a captain');
  if (input.captainPlayerId !== null && !input.players.some((p) => p.playerId === input.captainPlayerId))
    throw new DomainError('CAPTAIN_NOT_IN_SQUAD', 'captain must be in the squad');

  const cap = rules.captain;
  const results: TeamPlayerResult[] = input.players.map((p) => {
    const counted = p.slot === 'STARTER' || active.has('BENCH_BOOST');
    let captainRule: CaptainRule = 'NONE';
    let bp = BP;
    if (p.playerId === input.captainPlayerId) {
      const triple = active.has('TRIPLE_CAPTAIN');
      const isSelf = p.linkedUserId !== null && p.linkedUserId === input.ownerUserId;
      if (!isSelf) {
        captainRule = triple ? 'TRIPLE_CAPTAIN' : 'CAPTAIN';
        bp = triple ? cap.tripleCaptainMultiplierBp : cap.captainMultiplierBp;
      } else if (triple && cap.tripleCaptainWithSelfCaptain === 'STACK') {
        captainRule = 'SELF_CAPTAIN_TRIPLE';
        bp = Math.round((cap.selfCaptainMultiplierBp * cap.tripleCaptainMultiplierBp) / BP);
      } else {
        captainRule = 'SELF_CAPTAIN';
        bp = cap.selfCaptainMultiplierBp;
      }
    }
    return {
      playerId: p.playerId,
      slot: p.slot,
      baseCentipoints: p.baseCentipoints,
      captainRule,
      multiplierBp: bp,
      countedCentipoints: counted ? applyMultiplier(p.baseCentipoints, bp) : 0,
      counted,
    };
  });

  const playersCentipoints = results.reduce((a, r) => a + r.countedCentipoints, 0);
  const transferPenaltyCentipoints = input.transferPenaltyPoints * CENTIPOINTS_PER_POINT;
  return {
    players: results,
    playersCentipoints,
    transferPenaltyCentipoints,
    totalCentipoints: playersCentipoints - transferPenaltyCentipoints,
  };
}

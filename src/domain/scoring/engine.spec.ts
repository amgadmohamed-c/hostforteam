import { DEFAULT_RULE_CONFIG as R } from '../rules/defaults';
import { resolveRuleConfig } from '../rules/resolve';
import { PlayerMatchStats, TeamPlayerInput, applyMultiplier, computeTeamScore, scorePlayer } from './engine';

const stats = (o: Partial<PlayerMatchStats> = {}): PlayerMatchStats => ({
  minutesPlayed: 40, started: true, goals: 0, assists: 0, cleanSheet: false, saves: 0, penaltiesSaved: 0,
  goalsConceded: 0, defensiveContributions: 0, yellowCards: 0, redCards: 0, ownGoals: 0, ...o,
});
const OWNER = 'user-owner';
const tp = (id: string, base: number, slot: 'STARTER' | 'SUBSTITUTE' = 'STARTER', linkedUserId: string | null = null): TeamPlayerInput => ({ playerId: id, slot, baseCentipoints: base, linkedUserId });
const team = (o: Partial<Parameters<typeof computeTeamScore>[0]> = {}) =>
  computeTeamScore({ ownerUserId: OWNER, captainPlayerId: null, players: [], activeCards: [], rules: R, transferPenaltyPoints: 0, ...o });

describe('scorePlayer (position-aware)', () => {
  it('scores a striker: appearance + 2 goals + assist + yellow', () => {
    const r = scorePlayer('ST', stats({ goals: 2, assists: 1, yellowCards: 1 }), R.scoring);
    expect(r.baseCentipoints).toBe(100 + 2 * 300 + 300 - 100);
  });
  it('same goal is worth more for a defender than a striker', () => {
    expect(scorePlayer('DEF', stats({ goals: 1 }), R.scoring).baseCentipoints).toBeGreaterThan(scorePlayer('ST', stats({ goals: 1 }), R.scoring).baseCentipoints);
  });
  it('goalkeeper: clean sheet + saves; conceded goals deduct', () => {
    expect(scorePlayer('GK', stats({ cleanSheet: true, saves: 4, penaltiesSaved: 1 }), R.scoring).baseCentipoints).toBe(100 + 400 + 200 + 500);
    expect(scorePlayer('GK', stats({ goalsConceded: 3 }), R.scoring).baseCentipoints).toBe(100 - 300);
  });
  it('a non-appearing player gets no appearance/clean-sheet points', () => {
    expect(scorePlayer('GK', stats({ minutesPlayed: 0, cleanSheet: true }), R.scoring).baseCentipoints).toBe(0);
  });
  it('substitute appearance uses its own value', () => {
    expect(scorePlayer('MID', stats({ started: false }), R.scoring).baseCentipoints).toBe(50);
  });
  it('league override of one value leaves everything else on defaults', () => {
    const rules = resolveRuleConfig(R, { scoring: { save: 150 } });
    expect(scorePlayer('GK', stats({ saves: 2, goals: 1 }), rules.scoring).baseCentipoints).toBe(100 + 300 + 600);
  });
  it('rejects invalid raw stats', () => {
    expect(() => scorePlayer('ST', stats({ goals: -1 }), R.scoring)).toThrow(/goals/);
    expect(() => scorePlayer('ST', stats({ saves: 1.5 }), R.scoring)).toThrow(/saves/);
  });
});

describe('applyMultiplier rounding (half away from zero, integer-only)', () => {
  it.each([
    [125, 5_000, 63], [-125, 5_000, -63], [124, 5_000, 62], [-124, 5_000, -62],
    [100, 20_000, 200], [100, 15_000, 150], [0, 5_000, 0], [1, 5_000, 1], [-1, 5_000, -1],
  ])('%i x %i bp = %i', (n, bp, exp) => expect(applyMultiplier(n, bp)).toBe(exp));
});

describe('team score: captain rules', () => {
  const players = [tp('cap', 1_000, 'STARTER', null), tp('x', 400), tp('sub', 300, 'SUBSTITUTE')];

  it('no captain: plain sum of starters, bench excluded', () => {
    expect(team({ players }).playersCentipoints).toBe(1_400);
  });
  it('ordinary captain: x2 (not self)', () => {
    const r = team({ players, captainPlayerId: 'cap' });
    expect(r.players.find((p) => p.playerId === 'cap')).toMatchObject({ captainRule: 'CAPTAIN', countedCentipoints: 2_000 });
    expect(r.playersCentipoints).toBe(2_400);
  });
  it('captaining a player linked to ANOTHER user is an ordinary captain', () => {
    const ps = [tp('cap', 1_000, 'STARTER', 'someone-else')];
    expect(team({ players: ps, captainPlayerId: 'cap' }).playersCentipoints).toBe(2_000);
  });
  it('SELF-CAPTAIN: own identity gets 50%, with NO extra captain bonus', () => {
    const ps = [tp('me', 1_000, 'STARTER', OWNER), tp('x', 400)];
    const r = team({ players: ps, captainPlayerId: 'me' });
    expect(r.players[0]).toMatchObject({ captainRule: 'SELF_CAPTAIN', multiplierBp: 5_000, countedCentipoints: 500 });
    expect(r.playersCentipoints).toBe(900);
  });
  it('identity comes from the verified link, never from names', () => {
    // same display name is irrelevant: only linkedUserId === ownerUserId counts
    const ps = [tp('me', 1_000, 'STARTER', null)];
    expect(team({ players: ps, captainPlayerId: 'me' }).players[0]?.captainRule).toBe('CAPTAIN');
  });
  it('self-captain multiplier is a configurable policy', () => {
    const rules = resolveRuleConfig(R, { captain: { selfCaptainMultiplierBp: 7_500 } });
    expect(team({ rules, players: [tp('me', 1_000, 'STARTER', OWNER)], captainPlayerId: 'me' }).playersCentipoints).toBe(750);
  });
});

describe('team score: Triple Captain interaction', () => {
  const ps = [tp('cap', 1_000, 'STARTER', 'other'), tp('me', 1_000, 'STARTER', OWNER)];
  it('Triple Captain on an ordinary captain: x3', () => {
    expect(team({ players: [ps[0]!], captainPlayerId: 'cap', activeCards: ['TRIPLE_CAPTAIN'] }).playersCentipoints).toBe(3_000);
  });
  it('default STACK: self-captain penalty is PRESERVED (0.5 x 3 = 1.5), never bypassed to x3', () => {
    const r = team({ players: [ps[1]!], captainPlayerId: 'me', activeCards: ['TRIPLE_CAPTAIN'] });
    expect(r.players[0]).toMatchObject({ captainRule: 'SELF_CAPTAIN_TRIPLE', multiplierBp: 15_000, countedCentipoints: 1_500 });
    expect(r.playersCentipoints).not.toBe(3_000);
  });
  it('NO_EFFECT policy: the card does nothing for a self-captain', () => {
    const rules = resolveRuleConfig(R, { captain: { tripleCaptainWithSelfCaptain: 'NO_EFFECT' } });
    expect(team({ rules, players: [ps[1]!], captainPlayerId: 'me', activeCards: ['TRIPLE_CAPTAIN'] }).playersCentipoints).toBe(500);
  });
  it('Triple Captain without a captain, or a disabled card, is rejected', () => {
    expect(() => team({ players: ps, activeCards: ['TRIPLE_CAPTAIN'] })).toThrow(/requires a captain/);
    const rules = resolveRuleConfig(R, { cards: { enabled: { BENCH_BOOST: false } } });
    expect(() => team({ rules, players: ps, activeCards: ['BENCH_BOOST'] })).toThrow(/not enabled/);
  });
  it('captain must belong to the squad', () => {
    expect(() => team({ players: ps, captainPlayerId: 'ghost' })).toThrow(/squad/);
  });
});

describe('team score: Bench Boost, penalties, determinism', () => {
  it('Bench Boost counts the substitute', () => {
    const players = [tp('a', 500), tp('sub', 300, 'SUBSTITUTE')];
    expect(team({ players }).playersCentipoints).toBe(500);
    const r = team({ players, activeCards: ['BENCH_BOOST'] });
    expect(r.playersCentipoints).toBe(800);
    expect(r.players[1]?.counted).toBe(true);
  });
  it('transfer penalty is subtracted after multipliers and never multiplied', () => {
    const r = team({ players: [tp('a', 1_000)], captainPlayerId: 'a', transferPenaltyPoints: 4 });
    expect(r).toMatchObject({ playersCentipoints: 2_000, transferPenaltyCentipoints: 400, totalCentipoints: 1_600 });
  });
  it('same inputs always produce identical output (idempotent recalculation)', () => {
    const input = { players: [tp('me', 1_234, 'STARTER', OWNER), tp('b', 777)], captainPlayerId: 'me', activeCards: ['TRIPLE_CAPTAIN' as const] };
    expect(team(input)).toEqual(team(input));
  });
  it('odd centipoint values round once, at the end', () => {
    // 1.25 pts x 0.5 = 0.625 -> 0.63 (not 0.62 from banker's/floor rounding)
    expect(team({ players: [tp('me', 125, 'STARTER', OWNER)], captainPlayerId: 'me' }).playersCentipoints).toBe(63);
  });
});

import { PlayerMatchStats } from '../scoring/engine';
import { assertStatsConsistent, validateLineups } from './lineup';

const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i}`);
const rules = { startersCount: 5, maxSubstitutes: 1 };
const stats = (o: Partial<PlayerMatchStats> = {}): PlayerMatchStats => ({
  minutesPlayed: 40, started: true, goals: 0, assists: 0, cleanSheet: false, saves: 0, penaltiesSaved: 0,
  goalsConceded: 0, defensiveContributions: 0, yellowCards: 0, redCards: 0, ownGoals: 0, ...o,
});

describe('validateLineups', () => {
  it('accepts 5+1 vs 5', () => {
    expect(() => validateLineups({ starters: ids('a', 5), substitute: 'as' }, { starters: ids('b', 5) }, rules)).not.toThrow();
  });
  it('rejects wrong starter counts', () => {
    expect(() => validateLineups({ starters: ids('a', 4) }, { starters: ids('b', 5) }, rules)).toThrow(expect.objectContaining({ code: 'LINEUP_INVALID' }));
    expect(() => validateLineups({ starters: ids('a', 6) }, { starters: ids('b', 5) }, rules)).toThrow(expect.objectContaining({ code: 'LINEUP_INVALID' }));
  });
  it('rejects a player on both sides or twice on one side', () => {
    expect(() => validateLineups({ starters: ids('a', 5) }, { starters: [...ids('b', 4), 'a0'] }, rules)).toThrow(/more than once/);
    expect(() => validateLineups({ starters: [...ids('a', 4), 'a0'] }, { starters: ids('b', 5) }, rules)).toThrow(/more than once/);
    expect(() => validateLineups({ starters: ids('a', 5), substitute: 'a1' }, { starters: ids('b', 5) }, rules)).toThrow(/more than once/);
  });
  it('rejects a substitute when none are allowed', () => {
    expect(() => validateLineups({ starters: ids('a', 5), substitute: 'x' }, { starters: ids('b', 5) }, { startersCount: 5, maxSubstitutes: 0 })).toThrow(/substitute/);
  });
});

describe('assertStatsConsistent', () => {
  it('accepts a normal starter line and an unused substitute', () => {
    expect(() => assertStatsConsistent(stats({ goals: 2, assists: 1 }), 'STARTER')).not.toThrow();
    expect(() => assertStatsConsistent(stats({ minutesPlayed: 0, started: false }), 'SUBSTITUTE')).not.toThrow();
  });
  it('started flag must match the lineup role', () => {
    expect(() => assertStatsConsistent(stats({ started: false }), 'STARTER')).toThrow(/started must be true/);
    expect(() => assertStatsConsistent(stats({ started: true }), 'SUBSTITUTE')).toThrow(/started must be false/);
  });
  it('no events without minutes', () => {
    expect(() => assertStatsConsistent(stats({ minutesPlayed: 0, started: false, goals: 1 }), 'SUBSTITUTE')).toThrow(/0 minutes/);
    expect(() => assertStatsConsistent(stats({ minutesPlayed: 0, started: true }), 'STARTER')).toThrow(/played minutes/);
  });
  it('rejects impossible combinations', () => {
    expect(() => assertStatsConsistent(stats({ cleanSheet: true, goalsConceded: 1 }), 'STARTER')).toThrow(/clean sheet/);
    expect(() => assertStatsConsistent(stats({ yellowCards: 3 }), 'STARTER')).toThrow(/yellow/);
    expect(() => assertStatsConsistent(stats({ redCards: 2 }), 'STARTER')).toThrow(/red/);
    expect(() => assertStatsConsistent(stats({ saves: 1, penaltiesSaved: 2 }), 'STARTER')).toThrow(/penalties/);
  });
  it('reports every problem at once', () => {
    try {
      assertStatsConsistent(stats({ cleanSheet: true, goalsConceded: 1, yellowCards: 3 }), 'STARTER');
      fail('should throw');
    } catch (e: any) {
      expect(e.details.problems).toHaveLength(2);
    }
  });
});

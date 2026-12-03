import { computeStandings, rankMovement } from './standings';

const s = (teamId: string, gameweekNumber: number, totalCentipoints: number) => ({ teamId, gameweekNumber, totalCentipoints });

describe('computeStandings', () => {
  it('sums gameweeks, sorts descending and includes teams with no points', () => {
    const rows = computeStandings([s('a', 1, 500), s('a', 2, 300), s('b', 1, 900)], ['a', 'b', 'c']);
    expect(rows.map((r) => [r.teamId, r.rank, r.totalCentipoints, r.gameweeksPlayed])).toEqual([
      ['b', 1, 900, 1],
      ['a', 2, 800, 2],
      ['c', 3, 0, 0],
    ]);
    expect(rows[1]?.bestGameweekCentipoints).toBe(500);
    expect(rows[2]?.bestGameweekCentipoints).toBeNull();
  });
  it('equal totals share a rank and the next rank is skipped', () => {
    const rows = computeStandings([s('a', 1, 500), s('b', 1, 500), s('c', 1, 100)], ['a', 'b', 'c']);
    expect(rows.map((r) => r.rank)).toEqual([1, 1, 3]);
  });
  it('orders a tie by best gameweek, then team id (deterministic)', () => {
    const rows = computeStandings([s('a', 1, 400), s('a', 2, 100), s('b', 1, 250), s('b', 2, 250)], ['a', 'b']);
    expect(rows.map((r) => r.teamId)).toEqual(['a', 'b']);
    expect(rows.map((r) => r.rank)).toEqual([1, 1]);
  });
  it('supports negative totals (transfer penalties) and ignores unknown teams', () => {
    const rows = computeStandings([s('a', 1, -200), s('b', 1, 0), s('ghost', 1, 9999)], ['a', 'b']);
    expect(rows.map((r) => r.teamId)).toEqual(['b', 'a']);
  });
  it('upToGameweek ignores later gameweeks', () => {
    const rows = computeStandings([s('a', 1, 100), s('a', 2, 900), s('b', 1, 300)], ['a', 'b'], 1);
    expect(rows.map((r) => r.teamId)).toEqual(['b', 'a']);
  });
});

describe('rankMovement', () => {
  it('is previous rank minus current rank; null for a team with no previous row', () => {
    const prev = computeStandings([s('a', 1, 300), s('b', 1, 100)], ['a', 'b']);
    const cur = computeStandings([s('a', 1, 300), s('b', 1, 100), s('b', 2, 500)], ['a', 'b', 'c']);
    const m = rankMovement(cur, prev);
    expect(m.get('b')).toBe(1);
    expect(m.get('a')).toBe(-1);
    expect(m.get('c')).toBeNull();
  });
});

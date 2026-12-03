/** Pure season-standings maths. Input is the CURRENT score of each team in each FINALIZED gameweek. */
export interface TeamGameweekScore {
  teamId: string;
  gameweekNumber: number;
  totalCentipoints: number;
}

export interface StandingRow {
  rank: number;
  teamId: string;
  totalCentipoints: number;
  gameweeksPlayed: number;
  bestGameweekCentipoints: number | null;
}

/**
 * Season standings: total centipoints descending. Teams with equal totals SHARE a rank (1, 2, 2, 4);
 * inside a tie, the higher best-gameweek comes first, then teamId, so the order is deterministic.
 * Every team in `teamIds` appears, with zero points if it has no scored gameweek yet.
 * `upToGameweek` ignores later gameweeks (used for "standings after gameweek N" and rank movement).
 */
export function computeStandings(scores: TeamGameweekScore[], teamIds: string[], upToGameweek?: number): StandingRow[] {
  const acc = new Map<string, { total: number; played: number; best: number | null }>();
  for (const id of teamIds) acc.set(id, { total: 0, played: 0, best: null });
  for (const s of scores) {
    if (upToGameweek !== undefined && s.gameweekNumber > upToGameweek) continue;
    const a = acc.get(s.teamId);
    if (!a) continue; // a team that is not in the league list is ignored, never invented
    a.total += s.totalCentipoints;
    a.played += 1;
    a.best = a.best === null ? s.totalCentipoints : Math.max(a.best, s.totalCentipoints);
  }
  const sorted = [...acc.entries()]
    .map(([teamId, a]) => ({ teamId, totalCentipoints: a.total, gameweeksPlayed: a.played, bestGameweekCentipoints: a.best }))
    .sort(
      (x, y) =>
        y.totalCentipoints - x.totalCentipoints ||
        (y.bestGameweekCentipoints ?? -Infinity) - (x.bestGameweekCentipoints ?? -Infinity) ||
        x.teamId.localeCompare(y.teamId),
    );
  let rank = 0;
  return sorted.map((r, i) => {
    if (i === 0 || r.totalCentipoints !== sorted[i - 1]?.totalCentipoints) rank = i + 1;
    return { rank, ...r };
  });
}

/** Positive = climbed. null when the team had no previous standing to compare with. */
export function rankMovement(current: StandingRow[], previous: StandingRow[]): Map<string, number | null> {
  const prev = new Map(previous.map((r) => [r.teamId, r.rank]));
  return new Map(current.map((r) => [r.teamId, prev.has(r.teamId) ? (prev.get(r.teamId) as number) - r.rank : null]));
}

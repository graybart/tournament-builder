// Swiss-system pairing. Pure functions.

export interface SwissPairing {
  pairs: [number, number][];
  /** Team sitting out this round (odd team count), if any. */
  bye: number | null;
}

const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/**
 * Pair teams for the next Swiss round.
 * `ranked` is the current order, best first (Swiss record, then initial seed). Teams are paired
 * top-down with the nearest-ranked opponent they haven't played; if that paints the bottom into a
 * corner, it backtracks. With an odd count, the lowest-ranked team that hasn't had a bye sits out.
 * If no rematch-free pairing exists, rematches are allowed as a last resort (and reported).
 */
export function swissPairings(
  ranked: number[],
  played: [number, number][],
  hadBye: number[] = [],
): SwissPairing & { rematches: number } {
  const playedSet = new Set(played.map(([a, b]) => key(a, b)));
  let pool = [...ranked];
  let bye: number | null = null;
  if (pool.length % 2 === 1) {
    const byeSet = new Set(hadBye);
    const candidate = [...pool].reverse().find((t) => !byeSet.has(t)) ?? pool[pool.length - 1]!;
    bye = candidate;
    pool = pool.filter((t) => t !== candidate);
  }

  let steps = 0;
  const solve = (teams: number[], allowRematch: boolean): [number, number][] | null => {
    if (teams.length === 0) return [];
    if (++steps > 200_000) return null; // give up on a perfect pairing; fall back to rematches
    const [first, ...rest] = teams as [number, ...number[]];
    for (let i = 0; i < rest.length; i++) {
      const opp = rest[i]!;
      if (!allowRematch && playedSet.has(key(first, opp))) continue;
      const remaining = rest.filter((_, j) => j !== i);
      const sub = solve(remaining, allowRematch);
      if (sub) return [[first, opp], ...sub];
    }
    return null;
  };

  const clean = solve(pool, false);
  if (clean) return { pairs: clean, bye, rematches: 0 };
  steps = 0;
  const fallback = solve(pool, true)!;
  return { pairs: fallback, bye, rematches: fallback.filter(([a, b]) => playedSet.has(key(a, b))).length };
}

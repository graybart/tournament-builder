// Rematch guard: re-arrange some bracket lines so first-round opponents haven't met (or weren't in
// the same pool), changing as few lines as possible. Port of the GT Classic sheet's Bronze rule:
// cost = 100 per conflicting first-round pair + 1 per line that moved; lowest cost wins.

/**
 * @param teams team per line (index = line - 1), null when not known yet
 * @param pairs first-round pairs as 1-based line numbers
 * @param movable 1-based lines whose teams may be shuffled among themselves
 * @param conflict whether two teams must not meet in the first round
 * @returns the new team per line and how many lines changed
 */
export function guardLines(
  teams: (number | null)[],
  pairs: [number, number][],
  movable: number[],
  conflict: (a: number, b: number) => boolean,
): { teams: (number | null)[]; moved: number; conflicts: number } {
  const lines = movable.filter((l) => l >= 1 && l <= teams.length).slice(0, 8);
  const cost = (assign: (number | null)[]) => {
    let c = 0;
    for (const [x, y] of pairs) {
      const a = assign[x - 1];
      const b = assign[y - 1];
      if (a != null && b != null && conflict(a, b)) c += 100;
    }
    return c;
  };
  const original = lines.map((l) => teams[l - 1] ?? null);
  let best = { teams, cost: cost(teams), moved: 0 };
  if (best.cost === 0 || lines.length < 2) return { teams, moved: 0, conflicts: best.cost / 100 };

  const permute = (arr: (number | null)[], k = 0): void => {
    if (k === arr.length) {
      const next = teams.slice();
      lines.forEach((l, i) => (next[l - 1] = arr[i]!));
      const moved = arr.filter((t, i) => t !== original[i]).length;
      const c = cost(next) + moved;
      if (c < best.cost + best.moved) best = { teams: next, cost: c - moved, moved };
      return;
    }
    for (let i = k; i < arr.length; i++) {
      [arr[k], arr[i]] = [arr[i]!, arr[k]!];
      permute(arr, k + 1);
      [arr[k], arr[i]] = [arr[i]!, arr[k]!];
    }
  };
  permute(original.slice());
  return { teams: best.teams, moved: best.moved, conflicts: best.cost / 100 };
}

/** First-round line pairs of a standard bracket of `size` lines (1v8, 4v5, 3v6, 2v7 for 8). */
export function firstRoundPairs(order: number[]): [number, number][] {
  return Array.from({ length: order.length / 2 }, (_, i) => [order[2 * i]!, order[2 * i + 1]!] as [number, number]);
}

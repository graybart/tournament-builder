// Pool sizing and distribution. Pure functions.

/** Pool names: A, B, ... Z, AA, AB ... */
export function poolName(index: number): string {
  let n = index;
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

/**
 * Split `teamCount` teams into `poolCount` pools as evenly as possible.
 * Larger pools come first: 22 teams / 6 pools -> [4,4,4,4,3,3].
 */
export function poolSizes(teamCount: number, poolCount: number): number[] {
  if (poolCount <= 0) throw new Error("Need at least one pool");
  if (teamCount < 0) throw new Error("Team count can't be negative");
  const base = Math.floor(teamCount / poolCount);
  const extra = teamCount % poolCount;
  return Array.from({ length: poolCount }, (_, i) => base + (i < extra ? 1 : 0));
}

/**
 * Snake-distribute seeded teams into pools so each pool gets a fair mix.
 * Teams must already be sorted strongest first. Respects pool capacities from poolSizes():
 * when a pool is full it's skipped on later passes.
 *
 * 8 teams, 2 pools -> A: 1,4,5,8  B: 2,3,6,7
 */
export function snakeDistribute<T>(teamsBySeed: T[], sizes: number[]): T[][] {
  const total = sizes.reduce((a, b) => a + b, 0);
  if (total !== teamsBySeed.length) {
    throw new Error(`Pool sizes hold ${total} teams but ${teamsBySeed.length} were given`);
  }
  const pools: T[][] = sizes.map(() => []);
  let idx = 0;
  let forward = true;
  while (idx < teamsBySeed.length) {
    const order = sizes.map((_, i) => i);
    if (!forward) order.reverse();
    for (const p of order) {
      if (idx >= teamsBySeed.length) break;
      if (pools[p]!.length < sizes[p]!) pools[p]!.push(teamsBySeed[idx++]!);
    }
    forward = !forward;
  }
  return pools;
}

/**
 * Order teams for distribution: explicit seeds first (ascending), then unseeded teams
 * in their original order.
 */
export function orderBySeed<T extends { seed: number | null }>(teams: T[]): T[] {
  return teams
    .map((t, i) => ({ t, i }))
    .sort((x, y) => {
      const a = x.t.seed ?? Number.POSITIVE_INFINITY;
      const b = y.t.seed ?? Number.POSITIVE_INFINITY;
      return a === b ? x.i - y.i : a - b;
    })
    .map((x) => x.t);
}

/** Round-robin match count for a pool of n teams. */
export function roundRobinMatchCount(n: number): number {
  return (n * (n - 1)) / 2;
}

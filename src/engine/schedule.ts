// Pool-play schedule planning. Pure functions over plain ids — no DB, no dates.

export interface PlannedMatch<T> {
  a: T;
  b: T;
  work: T | null;
}

/** Every pair once: (0,1), (0,2) … for a full round robin. */
export function allPairs<T>(teams: T[]): [T, T][] {
  const out: [T, T][] = [];
  for (let i = 0; i < teams.length; i++) {
    for (let j = i + 1; j < teams.length; j++) out.push([teams[i]!, teams[j]!]);
  }
  return out;
}

/**
 * Circle-method rounds: each round every team plays at most once.
 * Odd team counts get a bye each round (the bye "team" is dropped).
 */
export function circleRounds<T>(teams: T[]): [T, T][][] {
  const BYE = Symbol("bye");
  const list: (T | typeof BYE)[] = [...teams];
  if (list.length % 2 === 1) list.push(BYE);
  const n = list.length;
  const rounds: [T, T][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const round: [T, T][] = [];
    for (let i = 0; i < n / 2; i++) {
      const x = list[i]!;
      const y = list[n - 1 - i]!;
      if (x !== BYE && y !== BYE) round.push([x, y]);
    }
    rounds.push(round);
    // Keep the first element fixed, rotate the rest clockwise.
    list.splice(1, 0, list.pop()!);
  }
  return rounds;
}

/**
 * Pairs for a partial round robin where each team plays about `matchesPerTeam` times.
 * Takes the first k circle-method rounds, so with an even team count every team plays exactly k;
 * with an odd count some teams play k-1 (they had a bye).
 */
export function partialPairs<T>(teams: T[], matchesPerTeam: number): [T, T][] {
  const rounds = circleRounds(teams);
  const k = Math.max(0, Math.min(matchesPerTeam, rounds.length));
  return rounds.slice(0, k).flat();
}

/**
 * Order a pool's matches for play on one court and pick a work (ref) team for each.
 *
 * Full 3- and 4-team pools use the standard USAV order (top two seeds meet last). Everything else is
 * ordered greedily: each next match is the pair whose teams have rested longest, breaking ties
 * by fewest matches played so far, then by input order. 4-team pools always have 2 unavoidable
 * back-to-backs; 5- and 6-team pools come out with none.
 *
 * Work team: never a team in the current match. Prefers the team with the fewest work assignments,
 * then one that isn't playing the next match, then one that just played (already at the court).
 */
export function orderPoolMatches<T>(teams: T[], pairs?: [T, T][]): PlannedMatch<T>[] {
  const ordered = pairs ? greedyOrder(teams, pairs) : (standardOrder(teams) ?? greedyOrder(teams, allPairs(teams)));
  return assignWorkTeams(teams, ordered);
}

/**
 * Standard USAV-style orders for full 3- and 4-team pools (positions are seeds within the pool).
 * The top two seeds meet in the last match.
 */
const STANDARD_ORDERS: Record<number, [number, number][]> = {
  3: [[1, 3], [2, 3], [1, 2]],
  4: [[1, 3], [2, 4], [1, 4], [2, 3], [3, 4], [1, 2]],
};

function standardOrder<T>(teams: T[]): [T, T][] | null {
  const template = STANDARD_ORDERS[teams.length];
  return template ? template.map(([x, y]) => [teams[x - 1]!, teams[y - 1]!]) : null;
}

function greedyOrder<T>(teams: T[], pairs: [T, T][]): [T, T][] {
  const lastPlayed = new Map<T, number>();
  const played = new Map<T, number>();
  const remaining = pairs.map((p, i) => ({ p, i }));
  const ordered: [T, T][] = [];

  const rest = (t: T, now: number) => now - (lastPlayed.get(t) ?? Number.NEGATIVE_INFINITY);

  while (remaining.length) {
    const now = ordered.length;
    let best = 0;
    for (let k = 1; k < remaining.length; k++) {
      const [a1, b1] = remaining[k]!.p;
      const [a0, b0] = remaining[best]!.p;
      const r1 = Math.min(rest(a1, now), rest(b1, now));
      const r0 = Math.min(rest(a0, now), rest(b0, now));
      if (r1 !== r0) {
        if (r1 > r0) best = k;
        continue;
      }
      const p1 = (played.get(a1) ?? 0) + (played.get(b1) ?? 0);
      const p0 = (played.get(a0) ?? 0) + (played.get(b0) ?? 0);
      if (p1 !== p0) {
        if (p1 < p0) best = k;
        continue;
      }
      if (remaining[k]!.i < remaining[best]!.i) best = k;
    }
    const { p } = remaining.splice(best, 1)[0]!;
    ordered.push(p);
    for (const t of p) {
      lastPlayed.set(t, now);
      played.set(t, (played.get(t) ?? 0) + 1);
    }
  }
  return ordered;
}

function assignWorkTeams<T>(teams: T[], ordered: [T, T][]): PlannedMatch<T>[] {
  const index = new Map(teams.map((t, i) => [t, i]));
  const workCount = new Map<T, number>();
  return ordered.map(([a, b], i) => {
    const next = ordered[i + 1];
    const prev = ordered[i - 1];
    const candidates = teams.filter((t) => t !== a && t !== b);
    candidates.sort((x, y) => {
      const wx = workCount.get(x) ?? 0;
      const wy = workCount.get(y) ?? 0;
      if (wx !== wy) return wx - wy;
      const nx = next?.includes(x) ? 1 : 0;
      const ny = next?.includes(y) ? 1 : 0;
      if (nx !== ny) return nx - ny;
      const px = prev?.includes(x) ? 0 : 1;
      const py = prev?.includes(y) ? 0 : 1;
      if (px !== py) return px - py;
      return index.get(x)! - index.get(y)!;
    });
    const work = candidates[0] ?? null;
    if (work !== null) workCount.set(work, (workCount.get(work) ?? 0) + 1);
    return { a, b, work };
  });
}

export interface PoolLoad<P> {
  pool: P;
  matchCount: number;
}

/**
 * Put pools on courts. Biggest pools first, each onto the least-loaded court (ties → earlier court).
 * With pools ≤ courts this gives one pool per court; extra pools stack onto the lightest courts
 * and play after the pool already there.
 * Returns, per court index, the pools it hosts in play order.
 */
export function assignPoolsToCourts<P>(pools: PoolLoad<P>[], courtCount: number): P[][] {
  if (courtCount < 1) throw new Error("Need at least one court");
  const load = Array.from({ length: courtCount }, () => 0);
  const out: P[][] = Array.from({ length: courtCount }, () => []);
  const sorted = pools.map((p, i) => ({ ...p, i })).sort((x, y) => y.matchCount - x.matchCount || x.i - y.i);
  for (const p of sorted) {
    let c = 0;
    for (let k = 1; k < courtCount; k++) if (load[k]! < load[c]!) c = k;
    out[c]!.push(p.pool);
    load[c]! += p.matchCount;
  }
  return out;
}

export interface PoolInput<T> {
  poolId: number;
  teams: T[];
}

export interface PlannedSlot<T> extends PlannedMatch<T> {
  poolId: number;
  round: number;
  courtIndex: number;
  queueOrder: number;
  number: number;
}

/**
 * Plan a whole pool stage: order each pool's matches, put pools on courts, and number matches
 * so numbers run roughly in time order (first match on every court, then second, …).
 */
export function planPoolStage<T>(
  poolsIn: PoolInput<T>[],
  courtCount: number,
  opts: { roundRobin: "full" | "partial"; matchesPerTeam?: number; firstNumber?: number },
): PlannedSlot<T>[] {
  const perPool = poolsIn.map((p) => {
    // Full round robin: let orderPoolMatches pick the standard USAV order where one exists.
    const pairs = opts.roundRobin === "partial" ? partialPairs(p.teams, opts.matchesPerTeam ?? 3) : undefined;
    return { poolId: p.poolId, matches: orderPoolMatches(p.teams, pairs) };
  });
  const byCourt = assignPoolsToCourts(
    perPool.map((p) => ({ pool: p, matchCount: p.matches.length })),
    courtCount,
  );

  const slots: Omit<PlannedSlot<T>, "number">[] = [];
  byCourt.forEach((poolsOnCourt, courtIndex) => {
    let q = 0;
    for (const p of poolsOnCourt) {
      p.matches.forEach((m, i) => slots.push({ ...m, poolId: p.poolId, round: i + 1, courtIndex, queueOrder: q++ }));
    }
  });

  const start = opts.firstNumber ?? 1;
  return slots
    .slice()
    .sort((x, y) => x.queueOrder - y.queueOrder || x.courtIndex - y.courtIndex)
    .map((s, i) => ({ ...s, number: start + i }));
}

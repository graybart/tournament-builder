// Seed brackets (and the Swiss stage) from pool standings. Pure functions.
import type { StandingRow } from "./standings";

export interface PoolResult {
  poolId: number;
  poolName: string;
  /** Final order, best first (manual overrides already applied). */
  rows: StandingRow[];
}

export interface SeedEntry {
  seed: number;
  teamId: number;
  poolId: number | null;
  place: number;
  /** e.g. "1st Pool A" */
  label: string;
  /** Why this team is at this seed, for organizers. */
  note: string;
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
}

const ratio = (x: number) => (Number.isFinite(x) ? x : 1e9);

/**
 * Compare two teams that finished in the same place in *different* pools. Uses only rates, so a
 * team from a 3-team pool isn't penalized against one from a 5-team pool:
 * match win %, then set win %, then point ratio. Returns <0 if `a` should seed higher.
 */
export function compareAcrossPools(a: StandingRow, b: StandingRow): number {
  return (
    b.matchWinPct - a.matchWinPct ||
    b.setPct - a.setPct ||
    ratio(b.pointRatio) - ratio(a.pointRatio)
  );
}

function describe(r: StandingRow): string {
  const rec = `${r.wins}-${r.losses}${r.splits ? `-${r.splits}` : ""}`;
  return `${rec}, sets ${(r.setPct * 100).toFixed(0)}%, pt ratio ${Number.isFinite(r.pointRatio) ? r.pointRatio.toFixed(3) : "∞"}`;
}

/**
 * Seeds for a bracket fed by pools.
 * All teams finishing `from`-th come first (best first across pools), then `from+1`-th, … `to`-th.
 * Then, if `bestOfNext` > 0, the best that many `to+1`-th place teams.
 * Pools too small to have a given place simply contribute nobody for it.
 */
export function seedFromPools(
  pools: PoolResult[],
  entry: { from: number; to: number; bestOfNext?: number },
): SeedEntry[] {
  const out: Omit<SeedEntry, "seed">[] = [];
  const takePlace = (place: number, limit?: number) => {
    const group = pools
      .map((p, poolIndex) => ({ p, poolIndex, row: p.rows[place - 1] }))
      .filter((g): g is { p: PoolResult; poolIndex: number; row: StandingRow } => !!g.row);
    group.sort((x, y) => compareAcrossPools(x.row, y.row) || x.poolIndex - y.poolIndex);
    const chosen = limit === undefined ? group : group.slice(0, limit);
    chosen.forEach((g, i) => {
      const prev = chosen[i - 1];
      const tiedWithPrev = prev && compareAcrossPools(prev.row, g.row) === 0;
      out.push({
        teamId: g.row.teamId,
        poolId: g.p.poolId,
        place,
        label: `${ordinal(place)} ${g.p.poolName}`,
        note:
          `${ordinal(place)} in ${g.p.poolName} (${describe(g.row)})` +
          (tiedWithPrev ? ` — identical rates to ${ordinal(prev.row.rank)} ${prev.p.poolName}; ordered by pool, check manually` : ""),
      });
    });
    if (limit !== undefined && group.length > limit && limit > 0) {
      const firstOut = group[limit]!;
      const lastIn = group[limit - 1]!;
      if (compareAcrossPools(lastIn.row, firstOut.row) === 0) {
        out[out.length - 1]!.note += ` — tied with ${firstOut.p.poolName}'s ${ordinal(place)} for the last spot; check manually`;
      }
    }
  };
  for (let place = entry.from; place <= entry.to; place++) takePlace(place);
  if (entry.bestOfNext && entry.bestOfNext > 0) takePlace(entry.to + 1, entry.bestOfNext);
  return out.map((e, i) => ({ ...e, seed: i + 1 }));
}

/** Seeds for a bracket fed by a single ranked list (Swiss standings). */
export function seedFromRanking(rows: StandingRow[], entry: { from: number; to: number }, label = "Swiss"): SeedEntry[] {
  return rows.slice(entry.from - 1, entry.to).map((r, i) => ({
    seed: i + 1,
    teamId: r.teamId,
    poolId: null,
    place: entry.from + i,
    label: `${ordinal(entry.from + i)} ${label}`,
    note: `${ordinal(entry.from + i)} in ${label} (${describe(r)})`,
  }));
}

/** How many teams a pool-fed bracket will hold, given pool sizes. */
export function bracketEntrantCount(poolSizes: number[], entry: { from: number; to: number; bestOfNext?: number }): number {
  let n = 0;
  for (let place = entry.from; place <= entry.to; place++) n += poolSizes.filter((s) => s >= place).length;
  if (entry.bestOfNext) n += Math.min(entry.bestOfNext, poolSizes.filter((s) => s >= entry.to + 1).length);
  return n;
}

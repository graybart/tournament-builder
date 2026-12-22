// Seed brackets (and the Swiss stage) from pool standings. Pure functions.
import type { StandingRow } from "./standings";
import type { BracketSlot } from "./types";
import { nextPowerOfTwo, seedLineOrder } from "./bracket";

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

// ---------- fixed slots ----------

export interface SlotPool {
  poolId: number;
  poolName: string;
  size: number;
}

/** Names used to describe slots that point at other stages, matches or teams. */
export interface SlotNames {
  stageName?: (id: number) => string;
  matchLabel?: (id: number) => string;
  teamName?: (id: number) => string;
}

/**
 * A team picked by comparing the same place across pools: "Best pool winner", "2nd-best pool
 * winner", "Best 2nd-place team", "3rd-best 2nd-place team"…
 */
export function crossPoolLabel(place: number, rank: number): string {
  const ordn = (k: number) => `${k}${k % 100 >= 11 && k % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][k % 10] ?? "th")}`;
  const which = rank === 1 ? "Best" : `${ordn(rank)}-best`;
  return place === 1 ? `${which} pool winner` : `${which} ${ordn(place)}-place team`;
}

/** "1st Pool A", "Best 3rd-place team", "5th Swiss", "Seed 7", "Winner of M31". */
export function slotLabel(slot: BracketSlot, poolName: (id: number) => string, rankLabel = "Swiss", names: SlotNames = {}): string {
  switch (slot.kind) {
    case "place":
      return `${ordinal(slot.place)} ${poolName(slot.poolId)}`;
    case "bestOf":
      return crossPoolLabel(slot.place, slot.rank);
    case "rank":
      return `${ordinal(slot.place)} ${slot.stageId && names.stageName ? names.stageName(slot.stageId) : rankLabel}`;
    case "seed":
      return `Seed ${slot.seed}`;
    case "result":
      return `${slot.result === "winner" ? "Winner" : "Loser"} of ${names.matchLabel ? names.matchLabel(slot.matchId) : `match ${slot.matchId}`}`;
    case "team":
      return names.teamName ? names.teamName(slot.teamId) : "Team";
  }
}

const poolOf = (s: BracketSlot) => (s.kind === "place" ? s.poolId : null);

/**
 * Swap slots of the same place so no first-round match pairs two teams from the same pool.
 * Seeds are 1-based positions in `slots`. Best effort: leaves a pairing alone if no swap fixes it.
 */
export function avoidSamePoolFirstRound(slots: BracketSlot[]): BracketSlot[] {
  const out = slots.slice();
  const n = out.length;
  if (n < 3) return out;
  const size = nextPowerOfTwo(n);
  const order = seedLineOrder(size);
  const pairs: [number, number][] = [];
  for (let i = 0; i < size / 2; i++) {
    const a = order[2 * i]!;
    const b = order[2 * i + 1]!;
    if (b <= n) pairs.push([a - 1, b - 1]);
  }
  const partner = new Map<number, number>();
  for (const [a, b] of pairs) {
    partner.set(a, b);
    partner.set(b, a);
  }
  const clash = (i: number) => {
    const j = partner.get(i);
    if (j === undefined) return false;
    const p = poolOf(out[i]!);
    return p !== null && p === poolOf(out[j]!);
  };
  for (const [, b] of pairs) {
    if (!clash(b)) continue;
    const place = out[b]!.kind === "place" ? (out[b] as { place: number }).place : -1;
    // Try swapping the lower seed with another slot of the same place.
    for (let k = 0; k < n; k++) {
      if (k === b || out[k]!.kind !== "place" || (out[k] as { place: number }).place !== place) continue;
      [out[b], out[k]] = [out[k]!, out[b]!];
      if (!clash(b) && !clash(k)) break;
      [out[b], out[k]] = [out[k]!, out[b]!];
    }
  }
  return out;
}

/**
 * Fixed slots for a bracket fed by pools, in seed order: every pool's `from`-th place (pool order),
 * then every pool's next place, … through `to`; then `bestOfNext` "best next-place" slots.
 * Pools too small for a place contribute nothing for it.
 */
export function fixedSlotsFromPools(pools: SlotPool[], entry: { from: number; to: number; bestOfNext?: number }): BracketSlot[] {
  const slots: BracketSlot[] = [];
  for (let place = entry.from; place <= entry.to; place++) {
    for (const p of pools) if (p.size >= place) slots.push({ kind: "place", poolId: p.poolId, place });
  }
  const next = entry.to + 1;
  const eligible = pools.filter((p) => p.size >= next).length;
  for (let r = 1; r <= Math.min(entry.bestOfNext ?? 0, eligible); r++) slots.push({ kind: "bestOf", place: next, rank: r });
  return avoidSamePoolFirstRound(slots);
}

/** Fixed slots for a bracket fed by a single ranking (Swiss): places from..to. */
export function fixedSlotsFromRanking(count: number, entry: { from: number; to: number }): BracketSlot[] {
  const last = Math.min(entry.to, count);
  const out: BracketSlot[] = [];
  for (let place = entry.from; place <= last; place++) out.push({ kind: "rank", place });
  return out;
}

/** Who currently fills each fixed slot (null when that place doesn't exist yet). */
export function resolveSlots(
  slots: BracketSlot[],
  pools: PoolResult[],
  ranking: StandingRow[] | null = null,
  rankLabel = "Swiss",
): { teamId: number | null; label: string; note: string }[] {
  const poolName = (id: number) => pools.find((p) => p.poolId === id)?.poolName ?? "?";
  const bestOfCache = new Map<number, { teamId: number; note: string }[]>();
  const bestOf = (place: number) => {
    if (!bestOfCache.has(place)) {
      const ranked = seedFromPools(pools, { from: place, to: place });
      bestOfCache.set(place, ranked.map((s) => ({ teamId: s.teamId, note: s.note })));
    }
    return bestOfCache.get(place)!;
  };
  return slots.map((slot) => {
    const label = slotLabel(slot, poolName, rankLabel);
    if (slot.kind === "place") {
      const row = pools.find((p) => p.poolId === slot.poolId)?.rows[slot.place - 1];
      return { teamId: row?.teamId ?? null, label, note: row ? `${label} (${describe(row)})` : `${label} — not decided` };
    }
    if (slot.kind === "bestOf") {
      const hit = bestOf(slot.place)[slot.rank - 1];
      return { teamId: hit?.teamId ?? null, label, note: hit ? `${label}: ${hit.note}` : `${label} — not decided` };
    }
    if (slot.kind !== "rank") return { teamId: null, label, note: `${label} — resolved elsewhere` };
    const row = ranking?.[slot.place - 1];
    return { teamId: row?.teamId ?? null, label, note: row ? `${label} (${describe(row)})` : `${label} — not decided` };
  });
}

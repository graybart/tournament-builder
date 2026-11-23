// Record-group Swiss (GT Classic style): fold pairing for round 1, waves, random draws within
// W-L groups avoiding rematches, elimination by losses, and tiered final order. Pure functions.
import type { StandingRow } from "./standings";
import type { TiebreakerKey } from "./types";

const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/** Round 1 "fold": seed k plays seed k + n/2 (1v9, 2v10, … for 16 teams). `ordered` is best first. */
export function foldPairs(ordered: number[]): [number, number][] {
  const half = Math.floor(ordered.length / 2);
  return Array.from({ length: half }, (_, i) => [ordered[i]!, ordered[i + half]!] as [number, number]);
}

/** Split pairs into waves alternately: pair 0 → wave 0, pair 1 → wave 1, … (1A: 1v9, 3v11…; 1B: 2v10…). */
export function alternateWaves<T>(pairs: T[], waveCount: number): T[][] {
  const n = Math.max(1, waveCount);
  const out: T[][] = Array.from({ length: n }, () => []);
  pairs.forEach((p, i) => out[i % n]!.push(p));
  return out;
}

export interface Record {
  teamId: number;
  wins: number;
  losses: number;
}

export interface RecordGroup {
  wins: number;
  losses: number;
  teamIds: number[];
}

/**
 * Group teams still playing by W-L record, fewest wins first (so 0-1 plays before 1-0, and 1-1
 * before 2-0). Teams with `eliminateAtLosses` losses are left out. Odd groups pass their last team
 * to the next group up so every group pairs evenly (a leftover single team gets the bye).
 */
export function recordGroups(records: Record[], eliminateAtLosses: number | null | undefined): { groups: RecordGroup[]; bye: number | null } {
  const active = records.filter((r) => !eliminateAtLosses || r.losses < eliminateAtLosses);
  const map = new Map<string, RecordGroup>();
  for (const r of active) {
    const k = `${r.wins}-${r.losses}`;
    if (!map.has(k)) map.set(k, { wins: r.wins, losses: r.losses, teamIds: [] });
    map.get(k)!.teamIds.push(r.teamId);
  }
  const groups = [...map.values()].sort((a, b) => a.wins - b.wins || b.losses - a.losses);
  let carry: number | null = null;
  for (const g of groups) {
    if (carry !== null) {
      g.teamIds.unshift(carry);
      carry = null;
    }
    if (g.teamIds.length % 2 === 1) carry = g.teamIds.pop()!;
  }
  return { groups: groups.filter((g) => g.teamIds.length > 0), bye: carry };
}

/** Small seeded RNG (mulberry32) so draws can be reproduced in tests. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * Random draw within a group (the popsicle sticks). With `avoidRematches`, searches random orders
 * for a pairing with no repeat opponents; if none exists, returns the draw with the fewest.
 */
export function randomDraw(
  teamIds: number[],
  played: [number, number][],
  rand: () => number,
  avoidRematches = true,
): { pairs: [number, number][]; rematches: number } {
  const seen = new Set(played.map(([a, b]) => key(a, b)));
  const count = (pairs: [number, number][]) => pairs.filter(([a, b]) => seen.has(key(a, b))).length;
  const toPairs = (order: number[]) => Array.from({ length: Math.floor(order.length / 2) }, (_, i) => [order[2 * i]!, order[2 * i + 1]!] as [number, number]);
  const first = toPairs(shuffle(teamIds, rand));
  if (!avoidRematches || count(first) === 0) return { pairs: first, rematches: count(first) };

  // Backtracking over a random order finds a rematch-free pairing whenever one exists.
  const solve = (left: number[]): [number, number][] | null => {
    if (left.length < 2) return [];
    const [a, ...rest] = left as [number, ...number[]];
    for (const b of shuffle(rest, rand)) {
      if (seen.has(key(a, b))) continue;
      const sub = solve(rest.filter((x) => x !== b));
      if (sub) return [[a, b], ...sub];
    }
    return null;
  };
  const clean = solve(shuffle(teamIds, rand));
  if (clean) return { pairs: clean, rematches: 0 };
  let best = first;
  for (let i = 0; i < 200; i++) {
    const p = toPairs(shuffle(teamIds, rand));
    if (count(p) < count(best)) best = p;
  }
  return { pairs: best, rematches: count(best) };
}

export interface TierInput {
  row: StandingRow;
  /** Played in the group with the most wins in the last round (e.g. the 2-0 group in round 3). */
  topGroupLastRound: boolean;
}

const val = (k: TiebreakerKey, r: StandingRow): number =>
  k === "matchWins" ? r.wins : k === "headToHead" ? 0 : Number.isFinite(r[k]) ? (r[k] as number) : 1e9;

/**
 * Tiered final order: tier = wins × 10 + (1 if in the top group last round); within a tier, the
 * given tiebreakers (default point differential, then set %). Higher is better everywhere.
 */
export function tierOrder(items: TierInput[], tiebreakers: TiebreakerKey[] = ["pointDiff", "setPct"]): { teamId: number; tier: number; note: string }[] {
  const tierOf = (x: TierInput) => x.row.wins * 10 + (x.topGroupLastRound ? 1 : 0);
  const sorted = items.slice().sort((x, y) => {
    const t = tierOf(y) - tierOf(x);
    if (t) return t;
    for (const k of tiebreakers) {
      const d = val(k, y.row) - val(k, x.row);
      if (d) return d;
    }
    return 0;
  });
  return sorted.map((x) => ({
    teamId: x.row.teamId,
    tier: tierOf(x),
    note: `${x.row.wins}-${x.row.losses}${x.topGroupLastRound ? " (top group last round)" : ""}, pt diff ${x.row.pointDiff > 0 ? "+" : ""}${x.row.pointDiff}, sets ${(x.row.setPct * 100).toFixed(0)}%`,
  }));
}

/**
 * If seed 1's last-round opponent ended up at seed 4, swap seeds 3 and 4 so the two sit in
 * opposite halves of an 8-team bracket and can only meet again in the final.
 */
export function separateFinalOpponent(order: number[], lastOpponentOf: (teamId: number) => number | null): { order: number[]; swapped: boolean } {
  if (order.length < 4) return { order, swapped: false };
  const opp = lastOpponentOf(order[0]!);
  if (opp !== null && order[3] === opp) {
    const next = order.slice();
    [next[2], next[3]] = [next[3]!, next[2]!];
    return { order: next, swapped: true };
  }
  return { order, swapped: false };
}

/**
 * Which wave each record group plays in. Waves that name a group get it; the remaining groups fill
 * the remaining waves fewest wins first, and any extras join the last wave.
 */
export function waveOfGroups(waves: { group?: { wins: number; losses: number } | null }[], groups: { wins: number; losses: number }[]): number[] {
  const out = groups.map(() => -1);
  const taken = new Set<number>();
  groups.forEach((g, gi) => {
    const w = waves.findIndex((x, wi) => !taken.has(wi) && x.group && x.group.wins === g.wins && x.group.losses === g.losses);
    if (w >= 0) {
      out[gi] = w;
      taken.add(w);
    }
  });
  const free = waves.map((_, i) => i).filter((i) => !taken.has(i) && !waves[i]!.group);
  let k = 0;
  groups.forEach((_, gi) => {
    if (out[gi]! >= 0) return;
    out[gi] = free.length ? free[Math.min(k++, free.length - 1)]! : Math.max(0, waves.length - 1);
  });
  return out;
}


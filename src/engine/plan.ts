// The format plan: an editable description of how a division plays, AES-style.
// Phases (rounds of the day) hold blocks: pools, Swiss rounds, brackets. Every team slot says
// where its team comes from. "Build" turns the plan into stages, pools and matches.
// Pure — shared by the server (build) and the builder UI.
import { buildBracket, roundName, type TemplateMatch } from "./bracket";
import { orderPoolMatches } from "./schedule";
import type { MatchFormat, TiebreakerKey } from "./types";

/** Where a team (or a ref) comes from. Block ids are plan ids, not database ids. */
export type Src =
  | { kind: "seed"; seed: number }
  | { kind: "team"; teamId: number }
  | { kind: "place"; block: string; pool: number; place: number }
  | { kind: "bestOf"; block: string; place: number; rank: number }
  | { kind: "rank"; block: string; place: number }
  | { kind: "result"; block: string; match: string; result: "winner" | "loser" };

export type WaveRefs = { kind: "none" } | { kind: "teams"; teams: Src[] } | { kind: "wave"; round: number; wave: number; result: "winner" | "loser" };

export interface PlanWave {
  label: string;
  /** "HH:MM" earliest start. */
  start: string | null;
  /** Courts in order: match 1 on the first, match 2 on the second… */
  courtIds: number[];
  refs: WaveRefs;
}

export interface PlanSwissRound {
  /** fold: top half v bottom half (1v9…); seeded: 1v2, 3v4…; draw: random within each W-L group. */
  pairing: "fold" | "seeded" | "draw";
  /** Own scoring for this round (null = the Swiss format). */
  format: MatchFormat | null;
  /** Round 1: pairs alternate between waves. Later rounds: one wave per record group, fewest wins first. */
  waves: PlanWave[];
}

export interface PlanPools {
  id: string;
  kind: "pools";
  name: string;
  /** Teams in seed order; snaked into the pools. */
  teams: Src[];
  poolCount: number;
  poolNames: string[];
  /** Court per pool (pool i plays on courtIds[i]). */
  courtIds: number[];
  start: string | null;
  /** Minutes between a pool's matches (each match is pinned to its slot). Null = back to back. */
  every: number | null;
  /** Match order by pool position: [a, b, ref]. Null = standard order. */
  order: [number, number, number | null][] | null;
  format: MatchFormat;
  tiebreakers: TiebreakerKey[];
  /** Comparing same-place teams across pools ("better 1st"). */
  crossPool: TiebreakerKey[];
}

export interface PlanSwiss {
  id: string;
  kind: "swiss";
  name: string;
  teams: Src[];
  format: MatchFormat;
  /** Teams stop after this many losses (null = everyone plays every round). */
  eliminateAtLosses: number | null;
  avoidRematches: boolean;
  ranking: { mode: "standings" | "tiers"; tiebreakers: TiebreakerKey[]; separateFinalOpponents: boolean };
  rounds: PlanSwissRound[];
}

export interface PlanMatchOverride {
  label?: string;
  courtId?: number | null;
  start?: string | null;
  /** Ref: a source, or none. Missing = the bracket's default (loser of a feeder match). */
  ref?: Src | { kind: "none" };
}

export interface PlanBracket {
  id: string;
  kind: "bracket";
  name: string;
  /** Bracket lines (seed lines) 1..n. Standard pairing: 1v8, 4v5, 3v6, 2v7. */
  lines: Src[];
  thirdPlace: boolean;
  /** Only play the first N rounds (a play-in). Null = all. */
  roundsToPlay: number | null;
  format: MatchFormat;
  roundFormats: (MatchFormat | null)[];
  /** When/where each round is played by default. */
  rounds: { start: string | null; courtIds: number[] }[];
  /** Move teams among these lines (fewest moves) to avoid first-round rematches / same-pool pairs. */
  guard: { lines: number[]; scope: "previous" | "pool" } | null;
  /** Per-match changes, keyed "round-pos". */
  matches: Record<string, PlanMatchOverride>;
}

export type PlanBlock = PlanPools | PlanSwiss | PlanBracket;

export interface PlanPhase {
  id: string;
  name: string;
  /** Blocks in this phase; Swiss blocks name the round shown here. */
  items: { block: string; round?: number }[];
}

export interface FormatPlan {
  version: 1;
  phases: PlanPhase[];
  blocks: PlanBlock[];
}

export const EMPTY_PLAN: FormatPlan = { version: 1, phases: [], blocks: [] };

export const BO3: MatchFormat = { mode: "best_of", sets: 3, targets: [25, 25, 15], winBy: 2 };
export const TWO_SETS: MatchFormat = { mode: "fixed_sets", sets: 2, targets: [25, 25], winBy: 2 };

export function newId(prefix = "b"): string {
  return `${prefix}${Math.random().toString(36).slice(2, 8)}`;
}

const ord = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
};

export const poolLetter = (i: number) => String.fromCharCode(65 + i);
export const poolNameOf = (b: PlanPools, i: number) => b.poolNames[i]?.trim() || `Pool ${poolLetter(i)}`;

/** Pool sizes when `n` teams are snaked into `k` pools. */
export function poolSizes(n: number, k: number): number[] {
  const pools = Math.max(1, k);
  return Array.from({ length: pools }, (_, i) => Math.floor(n / pools) + (i < n % pools ? 1 : 0));
}

/** Snake order: which list index goes to which pool, position by position. */
export function snake<T>(items: T[], k: number): T[][] {
  const out: T[][] = Array.from({ length: Math.max(1, k) }, () => []);
  items.forEach((x, i) => {
    const row = Math.floor(i / out.length);
    const col = i % out.length;
    out[row % 2 === 0 ? col : out.length - 1 - col]!.push(x);
  });
  return out;
}

/** Default match order for a pool of n, as 1-based positions with a ref. */
export function standardOrder(n: number): [number, number, number | null][] {
  const idx = Array.from({ length: n }, (_, i) => i + 1);
  return orderPoolMatches(idx).map((m) => [m.a, m.b, m.work]);
}

export interface PlanMatch {
  key: string;
  round: number;
  pos: number;
  third: boolean;
  template: TemplateMatch;
  label: string;
}

/** The matches a bracket block will have, in play order. */
export function bracketMatches(b: PlanBracket): PlanMatch[] {
  if (b.lines.length < 2) return [];
  const t = buildBracket(b.lines.length, { thirdPlace: b.thirdPlace }).filter((m) => !b.roundsToPlay || m.round <= b.roundsToPlay);
  const total = Math.max(...buildBracket(b.lines.length, { thirdPlace: b.thirdPlace }).map((m) => m.round));
  const ordered = t.slice().sort((x, y) => x.round - y.round || Number(!x.thirdPlace) - Number(!y.thirdPlace) || x.pos - y.pos);
  const perRound = new Map<number, number>();
  return ordered.map((m) => {
    const key = `${m.round}-${m.thirdPlace ? "3rd" : m.pos}`;
    const i = (perRound.get(m.round) ?? 0) + 1;
    perRound.set(m.round, i);
    const name = roundName(m.round, total, !!m.thirdPlace);
    const short = name === "Final" ? "F" : name === "Semifinals" ? "SF" : name === "Quarterfinals" ? "QF" : name === "Third place" ? "3rd" : `R${m.round}-`;
    const label = b.matches[key]?.label?.trim() || (name === "Final" || name === "Third place" ? (name === "Final" ? "Final" : "3rd place") : `${short}${i}`);
    return { key, round: m.round, pos: m.pos, third: !!m.thirdPlace, template: m, label };
  });
}

/** Number of bracket rounds actually played. */
export function bracketRoundCount(b: PlanBracket): number {
  return Math.max(0, ...bracketMatches(b).map((m) => m.round));
}

export function blockOf(plan: FormatPlan, id: string): PlanBlock | undefined {
  return plan.blocks.find((b) => b.id === id);
}

/** Human label for a source. */
export function srcLabel(src: Src, plan: FormatPlan, teamName: (id: number) => string = () => "Team"): string {
  switch (src.kind) {
    case "seed":
      return `Seed ${src.seed}`;
    case "team":
      return teamName(src.teamId);
    case "place": {
      const b = blockOf(plan, src.block);
      return b?.kind === "pools" ? `${ord(src.place)} ${poolNameOf(b, src.pool)}` : `${ord(src.place)} ?`;
    }
    case "bestOf": {
      const b = blockOf(plan, src.block);
      const n = b?.kind === "pools" ? b.poolCount : 0;
      const which = n === 2 ? (src.rank === 1 ? "Better" : "Other") : `#${src.rank}`;
      return n === 2 ? `${which} ${ord(src.place)} (${b?.name ?? "?"})` : `${ord(src.place)}-place ${which} (${b?.name ?? "?"})`;
    }
    case "rank":
      return `${ord(src.place)} ${blockOf(plan, src.block)?.name ?? "?"}`;
    case "result": {
      const b = blockOf(plan, src.block);
      const m = b?.kind === "bracket" ? bracketMatches(b).find((x) => x.key === src.match) : undefined;
      return `${src.result === "winner" ? "Winner" : "Loser"} of ${b?.name ?? "?"} ${m?.label ?? src.match}`;
    }
  }
}

/** Stable key for a source (key order can change after a round trip through the database). */
export const srcKey = (s: Src) =>
  JSON.stringify(
    Object.keys(s)
      .sort()
      .reduce<Record<string, unknown>>((o, k) => ((o[k] = (s as unknown as Record<string, unknown>)[k]), o), {}),
  );

export interface SrcOption {
  src: Src;
  label: string;
  group: string;
  /** Block the source comes out of (for ordering and the canvas). */
  from: string | null;
}

/** Every source a slot can use: seeds, teams, and the outputs of every other block. */
export function sourceOptions(plan: FormatPlan, opts: { seeds: number; teams: { id: number; name: string }[]; exclude?: string }): SrcOption[] {
  const out: SrcOption[] = [];
  for (let i = 1; i <= opts.seeds; i++) out.push({ src: { kind: "seed", seed: i }, label: `Seed ${i}`, group: "Division seeds", from: null });
  for (const b of plan.blocks) {
    if (b.id === opts.exclude) continue;
    if (b.kind === "pools") {
      const sizes = poolSizes(b.teams.length, b.poolCount);
      const max = Math.max(0, ...sizes);
      for (let place = 1; place <= max; place++)
        sizes.forEach((sz, p) => sz >= place && out.push({ src: { kind: "place", block: b.id, pool: p, place }, label: "", group: `${b.name}: by pool`, from: b.id }));
      if (b.poolCount > 1)
        for (let place = 1; place <= max; place++)
          for (let rank = 1; rank <= sizes.filter((s) => s >= place).length; rank++)
            out.push({ src: { kind: "bestOf", block: b.id, place, rank }, label: "", group: `${b.name}: across pools`, from: b.id });
    } else if (b.kind === "swiss") {
      for (let i = 1; i <= b.teams.length; i++) out.push({ src: { kind: "rank", block: b.id, place: i }, label: "", group: `${b.name}: final order`, from: b.id });
    } else {
      for (const m of bracketMatches(b))
        for (const result of ["winner", "loser"] as const)
          out.push({ src: { kind: "result", block: b.id, match: m.key, result }, label: "", group: `${b.name}: results`, from: b.id });
    }
  }
  for (const t of opts.teams) out.push({ src: { kind: "team", teamId: t.id }, label: t.name, group: "A specific team", from: null });
  const name = (id: number) => opts.teams.find((t) => t.id === id)?.name ?? "Team";
  return out.map((o) => ({ ...o, label: o.label || srcLabel(o.src, plan, name) }));
}

/** Teams that come out of a block (what later blocks can use). */
export function blockOutputs(plan: FormatPlan, b: PlanBlock): Src[] {
  if (b.kind === "pools") {
    const sizes = poolSizes(b.teams.length, b.poolCount);
    return sizes.flatMap((sz, p) => Array.from({ length: sz }, (_, i) => ({ kind: "place", block: b.id, pool: p, place: i + 1 }) as Src));
  }
  if (b.kind === "swiss") return Array.from({ length: b.teams.length }, (_, i) => ({ kind: "rank", block: b.id, place: i + 1 }) as Src);
  void plan;
  return [];
}

/**
 * Block ids a block takes teams (or refs) from. Bracket match refs are left out with
 * `buildDeps` (they're set after every block exists, so brackets can ref each other).
 */
export function blockInputs(b: PlanBlock, opts: { buildDeps?: boolean } = {}): string[] {
  const srcs: Src[] =
    b.kind === "pools"
      ? b.teams
      : b.kind === "swiss"
        ? [...b.teams, ...b.rounds.flatMap((r) => r.waves.flatMap((w) => (w.refs.kind === "teams" ? w.refs.teams : [])))]
        : [...b.lines, ...(opts.buildDeps ? [] : Object.values(b.matches).flatMap((m) => (m.ref && m.ref.kind !== "none" ? [m.ref as Src] : [])))];
  return [...new Set(srcs.flatMap((s) => ("block" in s ? [s.block] : [])))].filter((id) => id !== b.id);
}

/** Feeds-into edges for the canvas: team slots only (not refs). */
export function teamEdges(plan: FormatPlan): { from: string; to: string; count: number }[] {
  const map = new Map<string, number>();
  for (const b of plan.blocks) {
    const srcs = b.kind === "bracket" ? b.lines : b.teams;
    for (const s of srcs) if ("block" in s && s.block !== b.id) map.set(`${s.block}>${b.id}`, (map.get(`${s.block}>${b.id}`) ?? 0) + 1);
  }
  return [...map.entries()].map(([k, count]) => {
    const [from, to] = k.split(">") as [string, string];
    return { from, to, count };
  });
}

/** Blocks ordered so every block comes after the blocks it uses. Throws on a loop. */
export function buildOrder(plan: FormatPlan): PlanBlock[] {
  const done = new Set<string>();
  const out: PlanBlock[] = [];
  const visiting = new Set<string>();
  const visit = (b: PlanBlock) => {
    if (done.has(b.id)) return;
    if (visiting.has(b.id)) throw new Error(`${b.name} depends on itself through other stages.`);
    visiting.add(b.id);
    for (const id of blockInputs(b, { buildDeps: true })) {
      const dep = blockOf(plan, id);
      if (dep) visit(dep);
    }
    visiting.delete(b.id);
    done.add(b.id);
    out.push(b);
  };
  // Phase order first, then anything not placed in a phase.
  const ordered = [
    ...plan.phases.flatMap((p) => p.items.map((i) => i.block)),
    ...plan.blocks.map((b) => b.id),
  ];
  for (const id of [...new Set(ordered)]) {
    const b = blockOf(plan, id);
    if (b) visit(b);
  }
  return out;
}

export interface PlanIssue {
  level: "error" | "warning";
  block: string | null;
  message: string;
}

/** Problems and loose ends: missing teams, sources used twice, outputs nobody uses. */
export function checkPlan(plan: FormatPlan, ctx: { seeds: number; teams: { id: number; name: string }[] }): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const name = (id: number) => ctx.teams.find((t) => t.id === id)?.name ?? "Team";
  const used = new Map<string, string[]>();
  const use = (s: Src, where: string) => used.set(srcKey(s), [...(used.get(srcKey(s)) ?? []), where]);
  for (const b of plan.blocks) {
    const slots = b.kind === "bracket" ? b.lines : b.teams;
    if (b.kind === "bracket" && b.lines.length < 2) issues.push({ level: "error", block: b.id, message: `${b.name} needs at least 2 lines.` });
    if (b.kind === "pools") {
      if (b.poolCount < 1) issues.push({ level: "error", block: b.id, message: `${b.name} needs at least one pool.` });
      if (b.teams.some((s) => s.kind !== "seed" && s.kind !== "team"))
        issues.push({ level: "error", block: b.id, message: `${b.name}: pool teams must be division seeds or specific teams.` });
      if (poolSizes(b.teams.length, b.poolCount).some((s) => s < 2)) issues.push({ level: "error", block: b.id, message: `${b.name}: every pool needs at least 2 teams.` });
      if (b.courtIds.length < b.poolCount) issues.push({ level: "warning", block: b.id, message: `${b.name}: pick a court for each pool (${b.courtIds.length} of ${b.poolCount}).` });
    }
    if (b.kind === "swiss") {
      if (b.teams.length < 2 || b.teams.length % 2) issues.push({ level: "error", block: b.id, message: `${b.name} needs an even number of teams.` });
      if (!b.rounds.length) issues.push({ level: "error", block: b.id, message: `${b.name} has no rounds.` });
      b.rounds.forEach((r, i) => {
        if (!r.waves.length) issues.push({ level: "error", block: b.id, message: `${b.name} round ${i + 1} has no waves.` });
        if (r.waves.some((w) => !w.courtIds.length)) issues.push({ level: "warning", block: b.id, message: `${b.name} round ${i + 1}: some waves have no courts (the scheduler will pick).` });
      });
    }
    slots.forEach((s, i) => use(s, `${b.name} ${b.kind === "bracket" ? `line ${i + 1}` : `team ${i + 1}`}`));
    for (const s of slots) if ("block" in s && !blockOf(plan, s.block)) issues.push({ level: "error", block: b.id, message: `${b.name} uses a stage that no longer exists.` });
  }
  for (const [k, where] of used) {
    if (where.length > 1) issues.push({ level: "error", block: null, message: `${srcLabel(JSON.parse(k) as Src, plan, name)} is used ${where.length} times (${where.join(", ")}).` });
  }
  // Every seeded team should enter somewhere.
  const missingSeeds = Array.from({ length: ctx.seeds }, (_, i) => i + 1).filter((s) => !used.has(srcKey({ kind: "seed", seed: s })));
  const teamsUsed = [...used.keys()].filter((k) => k.includes('"team"')).length;
  if (plan.blocks.length && missingSeeds.length && missingSeeds.length > teamsUsed)
    issues.push({ level: "warning", block: null, message: `Seed${missingSeeds.length > 1 ? "s" : ""} ${compactRange(missingSeeds)} ${missingSeeds.length > 1 ? "aren't" : "isn't"} in any stage.` });
  // Outputs nobody picks up (teams whose day ends there).
  for (const b of plan.blocks) {
    // A cross-pool pick ("better 1st") takes that place from every pool.
    const bestPlaces = new Set([...used.keys()].map((k) => JSON.parse(k) as Src).filter((s) => s.kind === "bestOf" && s.block === b.id).map((s) => (s as { place: number }).place));
    const loose = blockOutputs(plan, b).filter((s) => !used.has(srcKey(s)) && !(s.kind === "place" && bestPlaces.has(s.place)));
    const later = plan.blocks.some((x) => blockInputs(x).includes(b.id));
    if (loose.length && later) issues.push({ level: "warning", block: b.id, message: `Not used later: ${loose.map((s) => srcLabel(s, plan, name)).join(", ")} — their day ends after ${b.name}.` });
  }
  try {
    buildOrder(plan);
  } catch (e) {
    issues.push({ level: "error", block: null, message: (e as Error).message });
  }
  return issues;
}

/** "1–4, 7, 9–10" */
export function compactRange(ns: number[]): string {
  const s = [...ns].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < s.length; ) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j]! + 1) j++;
    parts.push(j > i ? `${s[i]}–${s[j]}` : `${s[i]}`);
    i = j + 1;
  }
  return parts.join(", ");
}

/** Seeds from..to as sources. */
export const seedRange = (from: number, to: number): Src[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({ kind: "seed", seed: from + i }));

/** A plan block's display kind. */
export const KIND_LABEL: Record<PlanBlock["kind"], string> = { pools: "Pools", swiss: "Swiss", bracket: "Bracket" };

/** Swiss record groups a round will have, fewest wins first (for labels before results exist). */
export function swissGroups(b: PlanSwiss, round: number): { wins: number; losses: number; teams: number }[] {
  // Count teams per record after `round - 1` rounds, assuming even splits.
  let groups = new Map<string, { wins: number; losses: number; teams: number }>([["0-0", { wins: 0, losses: 0, teams: b.teams.length }]]);
  for (let r = 1; r < round; r++) {
    const next = new Map<string, { wins: number; losses: number; teams: number }>();
    for (const g of groups.values()) {
      if (b.eliminateAtLosses && g.losses >= b.eliminateAtLosses) {
        const k = `${g.wins}-${g.losses}`;
        next.set(k, { ...g, teams: (next.get(k)?.teams ?? 0) + g.teams });
        continue;
      }
      const half = g.teams / 2;
      for (const [w, l] of [
        [g.wins + 1, g.losses],
        [g.wins, g.losses + 1],
      ] as const) {
        const k = `${w}-${l}`;
        next.set(k, { wins: w, losses: l, teams: (next.get(k)?.teams ?? 0) + half });
      }
    }
    groups = next;
  }
  return [...groups.values()]
    .filter((g) => !b.eliminateAtLosses || g.losses < b.eliminateAtLosses)
    .sort((x, y) => x.wins - y.wins || y.losses - x.losses);
}

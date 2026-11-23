// Single-elimination brackets: structure (with byes) and resolution (who plays where). Pure functions.
import { matchResult } from "./score";
import type { MatchFormat, SetScore, SlotSource } from "./types";

/** Bracket line order for a power-of-two size: 8 -> [1,8,4,5,2,7,3,6]. Keeps top seeds apart. */
export function seedLineOrder(size: number): number[] {
  if (size < 2 || (size & (size - 1)) !== 0) throw new Error("Size must be a power of two ≥ 2");
  let order = [1, 2];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** A source that refers to another match in the template by key. */
export type TemplateSource = { kind: "seed"; seed: number } | { kind: "winner"; key: string } | { kind: "loser"; key: string };

export interface TemplateMatch {
  key: string;
  round: number;
  /** Position within its round, top to bottom. */
  pos: number;
  a: TemplateSource;
  b: TemplateSource;
  /** Suggested work team: the loser of a feeder match, when there is one. */
  work: TemplateSource | null;
  thirdPlace?: boolean;
}

/**
 * Build a single-elimination bracket for `n` seeded teams.
 * Byes go to the top seeds: with 12 teams in a 16-line bracket, seeds 1–4 skip round 1 and
 * appear directly in round 2. Optional third-place match between the semifinal losers.
 */
export function buildBracket(n: number, opts: { thirdPlace?: boolean } = {}): TemplateMatch[] {
  if (n < 2) return [];
  const size = nextPowerOfTwo(n);
  const order = seedLineOrder(size);
  const rounds = Math.log2(size);
  const out: TemplateMatch[] = [];

  // Round 1 "slots": either a real match or a team advancing on a bye.
  let slots: TemplateSource[] = [];
  for (let i = 0; i < size / 2; i++) {
    const s1 = order[2 * i]!;
    const s2 = order[2 * i + 1]!;
    if (s2 > n) {
      slots.push({ kind: "seed", seed: s1 });
      continue;
    }
    const key = `R1-${i}`;
    out.push({ key, round: 1, pos: i, a: { kind: "seed", seed: s1 }, b: { kind: "seed", seed: s2 }, work: null });
    slots.push({ kind: "winner", key });
  }

  for (let r = 2; r <= rounds; r++) {
    const next: TemplateSource[] = [];
    for (let i = 0; i < slots.length / 2; i++) {
      const a = slots[2 * i]!;
      const b = slots[2 * i + 1]!;
      const key = `R${r}-${i}`;
      const feeder = [a, b].find((x): x is Extract<TemplateSource, { kind: "winner" }> => x.kind === "winner");
      out.push({ key, round: r, pos: i, a, b, work: feeder ? { kind: "loser", key: feeder.key } : null });
      next.push({ kind: "winner", key });
    }
    slots = next;
  }

  if (opts.thirdPlace && size >= 4) {
    const semis = out.filter((m) => m.round === rounds - 1);
    // Semis can be missing when byes reach the final four directly; then a 3rd-place match makes no sense.
    if (semis.length === 2) {
      out.push({
        key: "3P",
        round: rounds,
        pos: 1,
        a: { kind: "loser", key: semis[0]!.key },
        b: { kind: "loser", key: semis[1]!.key },
        work: null,
        thirdPlace: true,
      });
    }
  }
  return out;
}

export function roundName(round: number, totalRounds: number, thirdPlace = false): string {
  if (thirdPlace) return "3rd place";
  const fromEnd = totalRounds - round;
  if (fromEnd === 0) return "Final";
  if (fromEnd === 1) return "Semifinals";
  if (fromEnd === 2) return "Quarterfinals";
  return `Round of ${2 ** (fromEnd + 1)}`;
}

// ---------- resolution ----------

export interface BracketMatchState {
  id: number;
  aSource: SlotSource | null;
  bSource: SlotSource | null;
  workSource: SlotSource | null;
  teamAId: number | null;
  teamBId: number | null;
  workTeamId: number | null;
  status: "scheduled" | "live" | "final";
  sets: SetScore[];
  needsReview: boolean;
  overrides: { teams?: boolean; work?: boolean };
  /** Own format when it differs from the stage's. */
  matchFormat?: MatchFormat | null;
}

/** Extra context for resolving sources that reach outside the bracket. */
export interface ResolveContext {
  /** Matches from other stages that sources may point at (winner/loser of a play-in, refs…). */
  others?: BracketMatchState[];
  /** Team for a `slot` source (refs like "4th Pool X"). */
  slotTeam?: (slot: import("./types").BracketSlot) => number | null;
}

export interface BracketUpdate {
  id: number;
  teamAId: number | null;
  teamBId: number | null;
  workTeamId: number | null;
  needsReview: boolean;
  /** Why the match was flagged, for organizers. */
  reviewReason: string | null;
}

/** Winner/loser of a match once it's final and decided; null otherwise. */
export function outcome(m: Pick<BracketMatchState, "status" | "sets" | "teamAId" | "teamBId" | "matchFormat">, format: MatchFormat) {
  if (m.status !== "final" || m.teamAId === null || m.teamBId === null) return null;
  const r = matchResult(m.sets, m.matchFormat ?? format);
  if (!r.winner) return null;
  return r.winner === "A" ? { winner: m.teamAId, loser: m.teamBId } : { winner: m.teamBId, loser: m.teamAId };
}

/**
 * Work out who should be in every bracket match from seeds and results, and decide what to do
 * where that differs from what's stored:
 * - unplayed, not hand-pinned → update the teams (TBD if not known yet)
 * - already live/final/scored → leave the teams alone and flag `needsReview`
 * - hand-pinned teams → leave alone, no flag
 * Returns only matches whose stored values should change.
 */
export function resolveBracket(
  matches: BracketMatchState[],
  seedTeam: Map<number, number | null>,
  format: MatchFormat,
  ctx: ResolveContext = {},
): BracketUpdate[] {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const other = new Map((ctx.others ?? []).map((m) => [m.id, m]));
  // Process in dependency order so later rounds see earlier rounds' resolved teams.
  const resolved = new Map<number, { teamAId: number | null; teamBId: number | null }>();
  const visiting = new Set<number>();

  const teamsOf = (id: number): { teamAId: number | null; teamBId: number | null } => {
    const hit = resolved.get(id);
    if (hit) return hit;
    const m = byId.get(id)!;
    if (visiting.has(id)) return { teamAId: m.teamAId, teamBId: m.teamBId }; // cycle guard
    visiting.add(id);
    const res = m.overrides.teams
      ? { teamAId: m.teamAId, teamBId: m.teamBId }
      : { teamAId: from(m.aSource, m.teamAId), teamBId: from(m.bSource, m.teamBId) };
    resolved.set(id, res);
    return res;
  };

  /** Team a source points at. Uses the *stored* teams of the feeder match plus its result. */
  function from(src: SlotSource | null, current: number | null): number | null {
    if (!src || src.kind === "team" || src.kind === "poolPlace") return current;
    if (src.kind === "seed") return seedTeam.get(src.seed) ?? null;
    if (src.kind === "slot") return ctx.slotTeam ? ctx.slotTeam(src.slot) : current;
    const feeder = byId.get(src.matchId) ?? other.get(src.matchId);
    if (!feeder) return null;
    // The feeder's *stored* result decides who advances, even if the feeder itself is flagged.
    const o = outcome(feeder, format);
    if (!o) return null;
    return src.kind === "winner" ? o.winner : o.loser;
  }

  const updates: BracketUpdate[] = [];
  for (const m of matches) {
    const want = teamsOf(m.id);
    const wantWork = m.overrides.work ? m.workTeamId : m.workSource ? from(m.workSource, m.workTeamId) : m.workTeamId;
    const played = m.status !== "scheduled" || m.sets.length > 0;
    const teamsDiffer = want.teamAId !== m.teamAId || want.teamBId !== m.teamBId;

    let next: BracketUpdate = {
      id: m.id,
      teamAId: m.teamAId,
      teamBId: m.teamBId,
      workTeamId: wantWork,
      needsReview: false,
      reviewReason: null,
    };
    if (teamsDiffer && !played) {
      next = { ...next, teamAId: want.teamAId, teamBId: want.teamBId };
    } else if (teamsDiffer && played) {
      next.needsReview = true;
      next.reviewReason = "An earlier result changed: this match was played with different teams than the bracket now gives.";
    }
    if (
      next.teamAId !== m.teamAId ||
      next.teamBId !== m.teamBId ||
      next.workTeamId !== m.workTeamId ||
      next.needsReview !== m.needsReview
    ) {
      updates.push(next);
    }
  }
  return updates;
}

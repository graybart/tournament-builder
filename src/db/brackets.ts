// Brackets and Swiss rounds: creation, seeding, propagation of results, review flags.
// Takes a transaction; no "server-only" so the seed script can use it.
import { and, asc, eq, inArray, max, sql } from "drizzle-orm";
import type { Tx } from "./client";
import { bracketSeeds, courts, divisions, matches, pools, poolTeams, scoreAudit, stages, teams, tournaments } from "./schema";
import { compactQueues, recomputeEstimates, ScheduleError } from "./schedule";
import { buildBracket, resolveBracket } from "@/engine/bracket";
import { bracketEntrantCount, seedFromPools, seedFromRanking, type SeedEntry } from "@/engine/seeding";
import { computeStandings, type StandingRow } from "@/engine/standings";
import { swissPairings } from "@/engine/swiss";
import {
  defaultTiebreakers,
  type BracketStageConfig,
  type MatchFormat,
  type SlotSource,
  type SwissStageConfig,
} from "@/engine/types";
import { poolStandings } from "@/lib/poolStandings";

type Stage = typeof stages.$inferSelect;

async function divisionOf(tx: Tx, tournamentId: number) {
  const [d] = await tx.select().from(divisions).where(eq(divisions.tournamentId, tournamentId)).orderBy(asc(divisions.sortOrder)).limit(1);
  if (!d) throw new ScheduleError("Tournament has no division.");
  return d;
}

export async function stagesOf(tx: Tx, tournamentId: number): Promise<Stage[]> {
  const rows = await tx
    .select({ s: stages })
    .from(stages)
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(eq(divisions.tournamentId, tournamentId))
    .orderBy(asc(stages.sortOrder), asc(stages.id));
  return rows.map((r) => r.s);
}

async function stageIn(tx: Tx, tournamentId: number, stageId: number) {
  const s = (await stagesOf(tx, tournamentId)).find((x) => x.id === stageId);
  if (!s) throw new ScheduleError("Stage not found.");
  return s;
}

async function teamNames(tx: Tx, tournamentId: number) {
  const rows = await tx.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.tournamentId, tournamentId));
  const m = new Map(rows.map((r) => [r.id, r.name]));
  return (id: number) => m.get(id) ?? "?";
}

// ---------- standings of a source stage ----------

/** Pool results for a pool stage (manual orders applied). */
async function poolResults(tx: Tx, tournamentId: number, stage: Stage) {
  const poolRows = await tx.select().from(pools).where(eq(pools.stageId, stage.id)).orderBy(asc(pools.sortOrder), asc(pools.id));
  const members = poolRows.length
    ? await tx.select().from(poolTeams).where(inArray(poolTeams.poolId, poolRows.map((p) => p.id))).orderBy(asc(poolTeams.position))
    : [];
  const matchRows = await tx.select().from(matches).where(eq(matches.stageId, stage.id));
  const nameOf = await teamNames(tx, tournamentId);
  const all = poolStandings(stage, poolRows, members, matchRows, nameOf);
  return {
    results: all.map((p) => ({ poolId: p.pool.id, poolName: p.pool.name, rows: p.rows })),
    sizes: all.map((p) => p.rows.length),
    complete: matchRows.length > 0 && matchRows.every((m) => m.status === "final"),
    unresolved: all.some((p) => p.rows.some((r) => r.unresolved)),
  };
}

/**
 * Swiss standings: Swiss matches only, tiebreakers as configured; anything still tied is ordered
 * by the initial (pool-play) seed so the ranking is always complete.
 */
export async function swissStandings(tx: Tx, tournamentId: number, stage: Stage): Promise<StandingRow[]> {
  const cfg = stage.config as SwissStageConfig;
  const seeds = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, stage.id)).orderBy(asc(bracketSeeds.seed));
  const teamIds = seeds.map((s) => s.teamId).filter((x): x is number => x !== null);
  const matchRows = await tx.select().from(matches).where(eq(matches.stageId, stage.id));
  const nameOf = await teamNames(tx, tournamentId);
  const rows = computeStandings(teamIds, matchRows, stage.matchFormat, cfg.tiebreakers ?? defaultTiebreakers(stage.matchFormat), nameOf);
  const seedIndex = new Map(teamIds.map((id, i) => [id, i]));
  const sorted = rows
    .slice()
    .sort((a, b) => a.rank - b.rank || seedIndex.get(a.teamId)! - seedIndex.get(b.teamId)!)
    .map((r) => (r.unresolved ? { ...r, unresolved: false, tieNotes: [...r.tieNotes.slice(0, -1), "Tie broken by pool-play seed."] } : r));
  return sorted.map((r, i) => ({ ...r, rank: i + 1 }));
}

/** Seeds a bracket *would* get from current standings. */
export async function computedSeeds(tx: Tx, tournamentId: number, bracket: Stage): Promise<{ seeds: SeedEntry[]; complete: boolean }> {
  const cfg = bracket.config as BracketStageConfig;
  const source = await stageIn(tx, tournamentId, cfg.sourceStageId);
  if (source.type === "pool") {
    const pr = await poolResults(tx, tournamentId, source);
    const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
    const entry = t?.settings.advanceBestThirds ? cfg.entry : { from: cfg.entry.from, to: cfg.entry.to };
    return { seeds: seedFromPools(pr.results, entry), complete: pr.complete };
  }
  const rows = await swissStandings(tx, tournamentId, source);
  const sm = await tx.select({ status: matches.status, round: matches.round }).from(matches).where(eq(matches.stageId, source.id));
  const sc = source.config as SwissStageConfig;
  const complete = sm.length > 0 && sm.every((m) => m.status === "final") && Math.max(...sm.map((m) => m.round)) >= sc.rounds;
  return { seeds: seedFromRanking(rows, cfg.entry), complete };
}

// ---------- court placement ----------

/**
 * Put new matches (given in play order) on whichever court frees up first. Each goes after the
 * last match of its own or an earlier stage on that court, so e.g. Swiss rounds created after a
 * bracket still play before it.
 *
 * The choice is made on the *computed* queues (ignoring hand moves) and recorded as the planned
 * placement; the live queues get the same court, inserted at the matching stage position.
 */
async function placeOnCourts(tx: Tx, tournamentId: number, matchIds: number[]) {
  if (!matchIds.length) return;
  await recomputeEstimates(tx, tournamentId);
  const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
  const dur = (t?.settings.defaultMatchMinutes ?? 50) * 60_000;
  const courtRows = await tx.select().from(courts).where(eq(courts.tournamentId, tournamentId)).orderBy(asc(courts.sortOrder), asc(courts.id));
  if (!courtRows.length) return;
  const stageIds = (await stagesOf(tx, tournamentId)).map((x) => x.id);
  const rows = await tx
    .select({
      id: matches.id,
      courtId: matches.courtId,
      q: matches.queueOrder,
      pCourt: matches.plannedCourtId,
      pq: matches.plannedQueueOrder,
      est: matches.estStart,
      stageOrder: stages.sortOrder,
    })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .where(inArray(matches.stageId, stageIds));
  const fresh = new Set(matchIds);
  const stageOrderOf = new Map(rows.map((r) => [r.id, r.stageOrder]));
  type Slot = { id: number; stageOrder: number; end: number };
  const planned = new Map<number, Slot[]>(courtRows.map((c) => [c.id, []]));
  const live = new Map<number, Slot[]>(courtRows.map((c) => [c.id, []]));
  for (const r of rows.filter((r) => !fresh.has(r.id)).sort((a, b) => (a.pq ?? 0) - (b.pq ?? 0))) {
    if (r.pCourt !== null && planned.has(r.pCourt)) planned.get(r.pCourt)!.push({ id: r.id, stageOrder: r.stageOrder, end: (r.est?.getTime() ?? 0) + dur });
  }
  for (const r of rows.filter((r) => !fresh.has(r.id)).sort((a, b) => (a.q ?? 0) - (b.q ?? 0))) {
    if (r.courtId !== null && live.has(r.courtId)) live.get(r.courtId)!.push({ id: r.id, stageOrder: r.stageOrder, end: 0 });
  }
  const insertAt = (q: Slot[], so: number) => {
    let idx = 0;
    for (let i = 0; i < q.length; i++) if (q[i]!.stageOrder <= so) idx = i + 1;
    return idx;
  };
  for (const id of matchIds) {
    const so = stageOrderOf.get(id) ?? 0;
    let bestCourt = courtRows[0]!.id;
    let bestIdx = 0;
    let bestEnd = Infinity;
    for (const c of courtRows) {
      const q = planned.get(c.id)!;
      const idx = insertAt(q, so);
      const end = idx > 0 ? q[idx - 1]!.end : 0;
      if (end < bestEnd) {
        bestEnd = end;
        bestCourt = c.id;
        bestIdx = idx;
      }
    }
    planned.get(bestCourt)!.splice(bestIdx, 0, { id, stageOrder: so, end: bestEnd + dur });
    const lq = live.get(bestCourt)!;
    lq.splice(insertAt(lq, so), 0, { id, stageOrder: so, end: 0 });
  }
  const before = new Map(rows.map((r) => [r.id, r]));
  for (const [courtId, q] of planned) {
    for (let i = 0; i < q.length; i++) {
      const b = before.get(q[i]!.id);
      if (fresh.has(q[i]!.id) || b?.pq !== i || b?.pCourt !== courtId) {
        await tx.update(matches).set({ plannedCourtId: courtId, plannedQueueOrder: i }).where(eq(matches.id, q[i]!.id));
      }
    }
  }
  for (const [courtId, q] of live) {
    for (let i = 0; i < q.length; i++) {
      const b = before.get(q[i]!.id);
      if (fresh.has(q[i]!.id) || b?.q !== i || b?.courtId !== courtId) {
        await tx.update(matches).set({ courtId, queueOrder: i }).where(eq(matches.id, q[i]!.id));
      }
    }
  }
  await recomputeEstimates(tx, tournamentId);
}

async function nextMatchNumber(tx: Tx, tournamentId: number) {
  const ids = (await stagesOf(tx, tournamentId)).map((s) => s.id);
  const [r] = ids.length ? await tx.select({ n: max(matches.number) }).from(matches).where(inArray(matches.stageId, ids)) : [{ n: 0 }];
  return (r?.n ?? 0) + 1;
}

// ---------- brackets ----------

export interface CreateBracketInput {
  name: string;
  sourceStageId: number;
  entry: { from: number; to: number; bestOfNext?: number };
  thirdPlace: boolean;
  format: MatchFormat;
}

export async function createBracketStage(tx: Tx, tournamentId: number, input: CreateBracketInput) {
  const div = await divisionOf(tx, tournamentId);
  const all = await stagesOf(tx, tournamentId);
  const source = all.find((s) => s.id === input.sourceStageId);
  if (!source || source.type === "bracket") throw new ScheduleError("Pick pool play or Swiss as the source.");
  if (input.entry.from < 1 || input.entry.to < input.entry.from) throw new ScheduleError("Check the places: “from” must be ≤ “to”.");

  let n: number;
  if (source.type === "pool") {
    const pr = await poolResults(tx, tournamentId, source);
    const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
    n = bracketEntrantCount(pr.sizes, t?.settings.advanceBestThirds ? input.entry : { from: input.entry.from, to: input.entry.to });
  } else {
    const [c] = await tx.select({ n: sql<number>`count(*)::int` }).from(bracketSeeds).where(eq(bracketSeeds.stageId, source.id));
    n = Math.max(0, Math.min(input.entry.to, c?.n ?? 0) - input.entry.from + 1);
  }
  if (n < 2) throw new ScheduleError(`Only ${n} team(s) would qualify — a bracket needs at least 2.`);

  const config: BracketStageConfig = { thirdPlace: input.thirdPlace, entry: input.entry, sourceStageId: source.id };
  const [stage] = await tx
    .insert(stages)
    .values({
      divisionId: div.id,
      type: "bracket",
      name: input.name.trim() || "Bracket",
      sortOrder: Math.max(...all.map((s) => s.sortOrder)) + 1,
      matchFormat: input.format,
      config,
    })
    .returning();

  const template = buildBracket(n, { thirdPlace: input.thirdPlace });
  // Play order: by round, top to bottom; third place just before the final.
  const ordered = template.slice().sort((a, b) => a.round - b.round || Number(!a.thirdPlace) - Number(!b.thirdPlace) || a.pos - b.pos);
  let num = await nextMatchNumber(tx, tournamentId);
  const inserted = await tx
    .insert(matches)
    .values(ordered.map((m) => ({ stageId: stage!.id, number: num++, round: m.round, bracketPos: m.thirdPlace ? 1 : m.pos })))
    .returning({ id: matches.id });
  const idOf = new Map(ordered.map((m, i) => [m.key, inserted[i]!.id]));
  const toSlot = (s: (typeof template)[number]["a"] | null): SlotSource | null =>
    !s ? null : s.kind === "seed" ? s : { kind: s.kind, matchId: idOf.get(s.key)! };
  for (const m of ordered) {
    await tx
      .update(matches)
      .set({ teamASource: toSlot(m.a), teamBSource: toSlot(m.b), workSource: toSlot(m.work) })
      .where(eq(matches.id, idOf.get(m.key)!));
  }
  await tx.insert(bracketSeeds).values(Array.from({ length: n }, (_, i) => ({ stageId: stage!.id, seed: i + 1 })));

  await placeOnCourts(tx, tournamentId, inserted.map((r) => r.id));
  await propagateBrackets(tx, tournamentId);
  return { stage: stage!, entrants: n, matchCount: inserted.length };
}

async function bracketStarted(tx: Tx, stageId: number) {
  const [r] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(matches)
    .where(and(eq(matches.stageId, stageId), sql`(${matches.status} <> 'scheduled' or jsonb_array_length(${matches.sets}) > 0)`));
  return (r?.n ?? 0) > 0;
}

/**
 * Write computed seeds into a bracket's seed rows. Manual seeds are kept unless `resetManual`.
 * A team that holds a manual seed is never also placed at an auto seed.
 */
async function writeAutoSeeds(tx: Tx, tournamentId: number, bracket: Stage, resetManual: boolean) {
  const { seeds } = await computedSeeds(tx, tournamentId, bracket);
  const rows = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, bracket.id)).orderBy(asc(bracketSeeds.seed));
  const manualTeams = new Set(resetManual ? [] : rows.filter((r) => r.source === "manual" && r.teamId).map((r) => r.teamId!));
  const queue = seeds.filter((s) => !manualTeams.has(s.teamId));
  for (const r of rows) {
    const computed = seeds[r.seed - 1];
    if (!resetManual && r.source === "manual") {
      if (computed && r.label !== computed.label) await tx.update(bracketSeeds).set({ label: computed.label }).where(and(eq(bracketSeeds.stageId, bracket.id), eq(bracketSeeds.seed, r.seed)));
      continue;
    }
    // Same seed position if possible, otherwise the next unused computed team.
    let pick = computed && !manualTeams.has(computed.teamId) ? computed : undefined;
    if (pick) queue.splice(queue.indexOf(pick), 1);
    else pick = queue.shift();
    const next = { teamId: pick?.teamId ?? null, label: computed?.label ?? pick?.label ?? "", note: pick?.note ?? "", source: "auto" as const };
    if (next.teamId !== r.teamId || next.label !== r.label || next.note !== r.note || r.source !== "auto") {
      await tx.update(bracketSeeds).set(next).where(and(eq(bracketSeeds.stageId, bracket.id), eq(bracketSeeds.seed, r.seed)));
    }
  }
}

/**
 * Bring every bracket up to date:
 * - Until a bracket's first match starts, its automatic seeds follow the live standings
 *   (so the public "projected" path is always current). After that, seeds freeze and changes in
 *   standings are offered on the Brackets tab instead.
 * - Teams flow from seeds and results into later rounds; played matches that no longer match are flagged.
 */
export async function propagateBrackets(tx: Tx, tournamentId: number) {
  const brackets = (await stagesOf(tx, tournamentId)).filter((s) => s.type === "bracket");
  for (const b of brackets) {
    if (!(await bracketStarted(tx, b.id))) await writeAutoSeeds(tx, tournamentId, b, false);
    const seeds = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, b.id));
    const seedTeam = new Map(seeds.map((s) => [s.seed, s.teamId]));
    const ms = await tx.select().from(matches).where(eq(matches.stageId, b.id));
    const updates = resolveBracket(
      ms.map((m) => ({
        id: m.id,
        aSource: m.teamASource,
        bSource: m.teamBSource,
        workSource: m.workSource,
        teamAId: m.teamAId,
        teamBId: m.teamBId,
        workTeamId: m.workTeamId,
        status: m.status,
        sets: m.sets,
        needsReview: m.needsReview,
        overrides: m.overrides,
      })),
      seedTeam,
      b.matchFormat,
    );
    for (const u of updates) {
      await tx
        .update(matches)
        .set({ teamAId: u.teamAId, teamBId: u.teamBId, workTeamId: u.workTeamId, needsReview: u.needsReview, reviewReason: u.reviewReason })
        .where(eq(matches.id, u.id));
    }
  }
}

/** Re-apply seeds from current standings (keeps hand-set seeds unless resetManual). */
export async function reseedBracket(tx: Tx, tournamentId: number, stageId: number, resetManual: boolean) {
  const b = await stageIn(tx, tournamentId, stageId);
  if (b.type !== "bracket") throw new ScheduleError("Not a bracket.");
  await writeAutoSeeds(tx, tournamentId, b, resetManual);
  await propagateBrackets(tx, tournamentId);
}

/** Hand-set one seed. If that team already holds another seed in this bracket, the two swap. */
export async function setSeed(tx: Tx, tournamentId: number, stageId: number, seed: number, teamId: number | null) {
  const b = await stageIn(tx, tournamentId, stageId);
  if (b.type !== "bracket") throw new ScheduleError("Not a bracket.");
  const rows = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, stageId));
  const target = rows.find((r) => r.seed === seed);
  if (!target) throw new ScheduleError("Seed not found.");
  if (teamId !== null) {
    const [ok] = await tx.select({ id: teams.id }).from(teams).where(and(eq(teams.id, teamId), eq(teams.tournamentId, tournamentId)));
    if (!ok) throw new ScheduleError("Unknown team.");
    const holder = rows.find((r) => r.teamId === teamId && r.seed !== seed);
    if (holder) {
      await tx
        .update(bracketSeeds)
        .set({ teamId: target.teamId, source: "manual", note: "Swapped by organizer." })
        .where(and(eq(bracketSeeds.stageId, stageId), eq(bracketSeeds.seed, holder.seed)));
    }
  }
  await tx
    .update(bracketSeeds)
    .set({ teamId, source: "manual", note: "Set by organizer." })
    .where(and(eq(bracketSeeds.stageId, stageId), eq(bracketSeeds.seed, seed)));
  await propagateBrackets(tx, tournamentId);
}

export async function deleteStage(tx: Tx, tournamentId: number, stageId: number) {
  const s = await stageIn(tx, tournamentId, stageId);
  if (s.type === "pool") throw new ScheduleError("Pool play can't be deleted here.");
  if (await bracketStarted(tx, stageId)) throw new ScheduleError("Matches in this stage have scores; clear them first.");
  const dependents = (await stagesOf(tx, tournamentId)).filter(
    (x) => x.type === "bracket" && (x.config as BracketStageConfig).sourceStageId === stageId,
  );
  if (dependents.length) throw new ScheduleError(`Delete ${dependents.map((d) => d.name).join(", ")} first; it is seeded from this stage.`);
  await tx.delete(stages).where(eq(stages.id, stageId));
  await compactQueues(tx, tournamentId);
  await recomputeEstimates(tx, tournamentId);
}

/**
 * Resolve a flagged match.
 * - "accept": clear its scores and let the bracket fill in the correct teams.
 * - "keep": pin the teams as played and clear the flag.
 */
export async function resolveReview(tx: Tx, tournamentId: number, matchId: number, action: "accept" | "keep", actor: string) {
  const [row] = await tx
    .select({ m: matches })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(and(eq(matches.id, matchId), eq(divisions.tournamentId, tournamentId)));
  if (!row) throw new ScheduleError("Match not found.");
  const m = row.m;
  if (action === "keep") {
    await tx
      .update(matches)
      .set({ needsReview: false, reviewReason: null, overrides: { ...m.overrides, teams: true }, version: m.version + 1 })
      .where(eq(matches.id, m.id));
  } else {
    await tx
      .update(matches)
      .set({
        sets: [],
        status: "scheduled",
        actualStart: null,
        actualEnd: null,
        finalizedAt: null,
        scoreChangedAt: null,
        needsReview: false,
        reviewReason: null,
        overrides: { ...m.overrides, teams: false },
        version: m.version + 1,
      })
      .where(eq(matches.id, m.id));
    await tx.insert(scoreAudit).values({
      tournamentId,
      matchId: m.id,
      actor,
      before: { sets: m.sets, status: m.status },
      after: { sets: [], status: "scheduled" },
      reason: "Cleared after an earlier result changed (bracket review).",
    });
  }
  await propagateBrackets(tx, tournamentId);
  await recomputeEstimates(tx, tournamentId);
}

/** Pinned bracket teams can be released back to automatic. */
export async function unpinTeams(tx: Tx, tournamentId: number, matchId: number) {
  const [row] = await tx
    .select({ m: matches })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(and(eq(matches.id, matchId), eq(divisions.tournamentId, tournamentId)));
  if (!row) throw new ScheduleError("Match not found.");
  await tx.update(matches).set({ overrides: { ...row.m.overrides, teams: false } }).where(eq(matches.id, matchId));
  await propagateBrackets(tx, tournamentId);
}

// ---------- Swiss ----------

export async function createSwissStage(tx: Tx, tournamentId: number, input: { rounds: number; format: MatchFormat; name?: string }) {
  const div = await divisionOf(tx, tournamentId);
  const all = await stagesOf(tx, tournamentId);
  if (all.some((s) => s.type === "swiss")) throw new ScheduleError("There is already a Swiss stage.");
  const pool = all.find((s) => s.type === "pool");
  if (!pool) throw new ScheduleError("Swiss needs pool play first.");
  const cfg: SwissStageConfig = { rounds: input.rounds, tiebreakers: defaultTiebreakers(input.format), sourceStageId: pool.id };
  const [stage] = await tx
    .insert(stages)
    .values({
      divisionId: div.id,
      type: "swiss",
      name: input.name?.trim() || "Swiss",
      sortOrder: Math.max(...all.map((s) => s.sortOrder)) + 1,
      matchFormat: input.format,
      config: cfg,
    })
    .returning();
  // Initial Swiss order = every team, seeded across pools by place then rates.
  const pr = await poolResults(tx, tournamentId, pool);
  const maxPlace = Math.max(0, ...pr.sizes);
  const seeds = seedFromPools(pr.results, { from: 1, to: maxPlace });
  if (seeds.length) {
    await tx.insert(bracketSeeds).values(
      seeds.map((s) => ({ stageId: stage!.id, seed: s.seed, teamId: s.teamId, label: s.label, note: s.note, source: "auto" as const })),
    );
  }
  return stage!;
}

/** Re-seed the Swiss starting order from pool standings (only before round 1 is generated). */
export async function reseedSwiss(tx: Tx, tournamentId: number, stageId: number) {
  const s = await stageIn(tx, tournamentId, stageId);
  const [c] = await tx.select({ n: sql<number>`count(*)::int` }).from(matches).where(eq(matches.stageId, s.id));
  if ((c?.n ?? 0) > 0) throw new ScheduleError("Swiss rounds already exist.");
  const pool = await stageIn(tx, tournamentId, (s.config as SwissStageConfig).sourceStageId);
  const pr = await poolResults(tx, tournamentId, pool);
  const seeds = seedFromPools(pr.results, { from: 1, to: Math.max(0, ...pr.sizes) });
  await tx.delete(bracketSeeds).where(eq(bracketSeeds.stageId, s.id));
  if (seeds.length) {
    await tx.insert(bracketSeeds).values(
      seeds.map((x) => ({ stageId: s.id, seed: x.seed, teamId: x.teamId, label: x.label, note: x.note, source: "auto" as const })),
    );
  }
}

/** Pair and schedule the next Swiss round from current Swiss standings. */
export async function generateSwissRound(tx: Tx, tournamentId: number, stageId: number, force = false) {
  const s = await stageIn(tx, tournamentId, stageId);
  if (s.type !== "swiss") throw new ScheduleError("Not a Swiss stage.");
  const cfg = s.config as SwissStageConfig;
  const existing = await tx.select().from(matches).where(eq(matches.stageId, s.id));
  const lastRound = Math.max(0, ...existing.map((m) => m.round));
  if (lastRound >= cfg.rounds) throw new ScheduleError(`All ${cfg.rounds} Swiss rounds are already scheduled.`);
  const unfinished = existing.filter((m) => m.status !== "final");
  if (unfinished.length && !force) {
    throw new ScheduleError(`${unfinished.length} match(es) from round ${lastRound} aren't final yet. Finish them first (or force it).`);
  }
  // Pool play must be done for round 1.
  if (lastRound === 0) {
    const pool = await stageIn(tx, tournamentId, cfg.sourceStageId);
    const pr = await poolResults(tx, tournamentId, pool);
    if (!pr.complete && !force) throw new ScheduleError("Pool play isn't finished. Finish it first (or force it).");
    await reseedSwiss(tx, tournamentId, s.id);
  }

  const ranked = (await swissStandings(tx, tournamentId, s)).map((r) => r.teamId);
  const played = existing.filter((m) => m.teamAId && m.teamBId).map((m) => [m.teamAId!, m.teamBId!] as [number, number]);
  const byes = cfg.byes ?? [];
  const pairing = swissPairings(ranked, played, byes.filter((b): b is number => b !== null));

  let num = await nextMatchNumber(tx, tournamentId);
  const inserted = await tx
    .insert(matches)
    .values(
      pairing.pairs.map(([a, b], i) => ({
        stageId: s.id,
        number: num++,
        round: lastRound + 1,
        bracketPos: i,
        teamAId: a,
        teamBId: b,
        teamASource: { kind: "team" as const },
        teamBSource: { kind: "team" as const },
      })),
    )
    .returning({ id: matches.id });
  const nextByes = [...byes];
  nextByes[lastRound] = pairing.bye;
  await tx.update(stages).set({ config: { ...cfg, byes: nextByes } }).where(eq(stages.id, s.id));
  await placeOnCourts(tx, tournamentId, inserted.map((r) => r.id));
  return { round: lastRound + 1, matches: inserted.length, bye: pairing.bye, rematches: pairing.rematches };
}

/** Remove the latest Swiss round if none of it has been played. */
export async function deleteLastSwissRound(tx: Tx, tournamentId: number, stageId: number) {
  const s = await stageIn(tx, tournamentId, stageId);
  const existing = await tx.select().from(matches).where(eq(matches.stageId, s.id));
  const lastRound = Math.max(0, ...existing.map((m) => m.round));
  if (!lastRound) throw new ScheduleError("No Swiss rounds yet.");
  const last = existing.filter((m) => m.round === lastRound);
  if (last.some((m) => m.status !== "scheduled" || m.sets.length)) throw new ScheduleError(`Round ${lastRound} has scores; clear them first.`);
  await tx.delete(matches).where(inArray(matches.id, last.map((m) => m.id)));
  const cfg = s.config as SwissStageConfig;
  await tx.update(stages).set({ config: { ...cfg, byes: (cfg.byes ?? []).slice(0, lastRound - 1) } }).where(eq(stages.id, s.id));
  await recomputeEstimates(tx, tournamentId);
  return lastRound;
}


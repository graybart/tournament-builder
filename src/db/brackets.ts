// Brackets and Swiss rounds: creation, seeding, propagation of results, review flags.
// Takes a transaction; no "server-only" so the seed script can use it.
import { and, asc, eq, inArray, max, sql } from "drizzle-orm";
import type { Tx } from "./client";
import { bracketSeeds, courts, divisions, matches, pools, poolTeams, scoreAudit, stages, teams, tournaments } from "./schema";
import { compactQueues, feedersOf, recomputeEstimates, refreshMovedFlags, ScheduleError, stageGraphOf } from "./schedule";
import { placeMatches, type PlanItem } from "@/engine/queue";
import { buildBracket, resolveBracket } from "@/engine/bracket";
import {
  bracketEntrantCount,
  fixedSlotsFromPools,
  fixedSlotsFromRanking,
  resolveSlots,
  seedFromPools,
  seedFromRanking,
  slotLabel,
} from "@/engine/seeding";
import { computeStandings, type StandingRow } from "@/engine/standings";
import { swissPairings } from "@/engine/swiss";
import {
  defaultTiebreakers,
  type BracketSlot,
  type BracketStageConfig,
  type MatchFormat,
  type SlotSource,
  type SwissStageConfig,
} from "@/engine/types";
import { poolStandings } from "@/lib/poolStandings";
import { getSiteSettings } from "./site";
import { bracketDeps, buildResolver, guardSeeds, swissFinalOrder, type Resolver } from "./format";

type Stage = typeof stages.$inferSelect;

async function divisionIn(tx: Tx, tournamentId: number, divisionId: number) {
  const [d] = await tx
    .select()
    .from(divisions)
    .where(and(eq(divisions.tournamentId, tournamentId), eq(divisions.id, divisionId)));
  if (!d) throw new ScheduleError("Division not found.");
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

export async function stageIn(tx: Tx, tournamentId: number, stageId: number) {
  const s = (await stagesOf(tx, tournamentId)).find((x) => x.id === stageId);
  if (!s) throw new ScheduleError("Stage not found.");
  return s;
}

export async function teamNames(tx: Tx, tournamentId: number) {
  const rows = await tx.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.tournamentId, tournamentId));
  const m = new Map(rows.map((r) => [r.id, r.name]));
  return (id: number) => m.get(id) ?? "?";
}

// ---------- standings of a source stage ----------

/** Pool results for a pool stage (manual orders applied). */
export async function poolResults(tx: Tx, tournamentId: number, stage: Stage) {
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

export interface ComputedSeed {
  seed: number;
  teamId: number | null;
  label: string;
  note: string;
}

/** Seeds a bracket *would* get from current standings (fixed: who fills each slot; ranked: the ranking). */
export async function computedSeeds(
  tx: Tx,
  tournamentId: number,
  bracket: Stage,
  resolver?: Resolver,
): Promise<{ seeds: ComputedSeed[]; complete: boolean }> {
  const cfg = bracket.config as BracketStageConfig;
  if (cfg.seeding === "fixed") {
    const r = resolver ?? (await buildResolver(tx, tournamentId));
    const rows = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, bracket.id)).orderBy(asc(bracketSeeds.seed));
    const resolved = rows.map((row) =>
      row.slot
        ? { seed: row.seed, ...r.resolve(row.slot, { divisionId: bracket.divisionId, defaultStageId: cfg.sourceStageId }) }
        : { seed: row.seed, teamId: null, label: row.label, note: "" },
    );
    return { seeds: await guardSeeds(tx, bracket, resolved, r), complete: r.complete(bracketDeps(cfg)) };
  }
  const source = await stageIn(tx, tournamentId, cfg.sourceStageId);
  if (source.type === "pool") {
    const pr = await poolResults(tx, tournamentId, source);
    const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
    const entry = t?.settings.advanceBestThirds ? cfg.entry : { from: cfg.entry.from, to: cfg.entry.to };
    return { seeds: seedFromPools(pr.results, entry), complete: pr.complete };
  }
  const order = await swissFinalOrder(tx, tournamentId, source);
  return { seeds: seedFromRanking(order.rows, cfg.entry, source.name), complete: order.complete };
}

// ---------- court placement ----------

/**
 * Put new matches (given in play order) where each can start earliest — usually as soon as the
 * stage that seeds it ends, running side by side with parallel brackets (Gold and Silver).
 *
 * The choice is made on the *computed* layout (ignoring hand moves) and recorded as the planned
 * placement. In the live queues each new match goes just before the first match that follows it
 * in the computed order, so organizers' hand moves elsewhere are left alone.
 */
export async function placeOnCourts(tx: Tx, tournamentId: number, matchIds: number[]) {
  if (!matchIds.length) return;
  const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
  const courtRows = await tx.select().from(courts).where(eq(courts.tournamentId, tournamentId)).orderBy(asc(courts.sortOrder), asc(courts.id));
  if (!courtRows.length) return;
  const stageIds = (await stagesOf(tx, tournamentId)).map((x) => x.id);
  const rows = await tx
    .select({ m: matches, stageStart: stages.startsAt })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .where(inArray(matches.stageId, stageIds));
  const { ancestors } = await stageGraphOf(tx, tournamentId);
  const fresh = new Set(matchIds);
  const toItem = (r: (typeof rows)[number], planned: boolean): PlanItem => ({
    id: r.m.id,
    status: r.m.status,
    actualStart: r.m.actualStart,
    actualEnd: r.m.actualEnd,
    notBefore: r.m.notBefore,
    stageStart: r.stageStart,
    courtId: fresh.has(r.m.id) ? null : planned ? r.m.plannedCourtId : r.m.courtId,
    queueOrder: fresh.has(r.m.id) ? null : planned ? r.m.plannedQueueOrder : r.m.queueOrder,
    stageId: r.m.stageId,
    feeders: feedersOf(r.m),
    minutes: r.m.minutes,
  });
  const byId = new Map(rows.map((r) => [r.m.id, r]));
  // Keep a division on its own courts: its usual courts, else the courts its pool play used.
  const stageOfMatch = new Map(rows.map((r) => [r.m.id, r.m.stageId]));
  const allStages = await stagesOf(tx, tournamentId);
  const divOfStage = new Map(allStages.map((x) => [x.id, x.divisionId]));
  const divId = divOfStage.get(stageOfMatch.get(matchIds[0]!) ?? -1);
  let allowed: number[] | undefined;
  if (divId !== undefined) {
    const [div] = await tx.select().from(divisions).where(eq(divisions.id, divId));
    if (div?.courtIds.length) allowed = div.courtIds;
    else {
      const used = new Set(
        rows
          .filter((r) => divOfStage.get(r.m.stageId) === divId && !fresh.has(r.m.id))
          .map((r) => r.m.plannedCourtId ?? r.m.courtId)
          .filter((c): c is number => c !== null),
      );
      // Only restrict when another division shares the tournament's courts.
      if (used.size && new Set(allStages.map((x) => x.divisionId)).size > 1) allowed = [...used];
    }
  }
  const planned = placeMatches(
    rows.filter((r) => !fresh.has(r.m.id)).map((r) => toItem(r, true)),
    matchIds.map((id) => toItem(byId.get(id)!, true)),
    courtRows.map((c) => c.id),
    (await getSiteSettings(tx)).defaultMatchMinutes,
    ancestors,
    allowed,
  );

  // Live queues: existing order, with each new match inserted before its computed successor.
  const live = new Map<number, number[]>(courtRows.map((c) => [c.id, []]));
  for (const r of rows.filter((r) => !fresh.has(r.m.id) && r.m.courtId !== null).sort((a, b) => (a.m.queueOrder ?? 0) - (b.m.queueOrder ?? 0))) {
    live.get(r.m.courtId!)?.push(r.m.id);
  }
  for (const [courtId, pq] of planned) {
    pq.forEach((id, i) => {
      if (!fresh.has(id)) return;
      const lq = live.get(courtId)!;
      const successor = pq.slice(i + 1).find((x) => lq.includes(x));
      lq.splice(successor === undefined ? lq.length : lq.indexOf(successor), 0, id);
    });
  }

  for (const [courtId, pq] of planned) {
    for (let i = 0; i < pq.length; i++) {
      const r = byId.get(pq[i]!)!;
      if (fresh.has(pq[i]!) || r.m.plannedCourtId !== courtId || r.m.plannedQueueOrder !== i) {
        await tx.update(matches).set({ plannedCourtId: courtId, plannedQueueOrder: i }).where(eq(matches.id, pq[i]!));
      }
    }
  }
  for (const [courtId, lq] of live) {
    for (let i = 0; i < lq.length; i++) {
      const r = byId.get(lq[i]!)!;
      if (fresh.has(lq[i]!) || r.m.courtId !== courtId || r.m.queueOrder !== i) {
        await tx.update(matches).set({ courtId, queueOrder: i }).where(eq(matches.id, lq[i]!));
      }
    }
  }
  await refreshMovedFlags(tx, tournamentId);
  await recomputeEstimates(tx, tournamentId);
}

/** The next free match number, past every used and reserved (undrawn Swiss) number. */
export async function nextMatchNumber(tx: Tx, tournamentId: number) {
  const all = await stagesOf(tx, tournamentId);
  const ids = all.map((s) => s.id);
  const [r] = ids.length ? await tx.select({ n: max(matches.number) }).from(matches).where(inArray(matches.stageId, ids)) : [{ n: 0 }];
  const held = all.flatMap((s) => (s.type === "swiss" ? Object.values((s.config as SwissStageConfig).reservedNumbers ?? {}).flat() : []));
  return Math.max(r?.n ?? 0, ...held) + 1;
}

// ---------- brackets ----------

export interface CreateBracketInput {
  name: string;
  sourceStageId: number;
  entry: { from: number; to: number; bestOfNext?: number };
  thirdPlace: boolean;
  format: MatchFormat;
  /** Default "fixed" (each line tied to a finishing place). */
  seeding?: "fixed" | "ranked";
}

export async function createBracketStage(tx: Tx, tournamentId: number, input: CreateBracketInput) {
  const all = await stagesOf(tx, tournamentId);
  const source = all.find((s) => s.id === input.sourceStageId);
  if (!source || source.type === "bracket") throw new ScheduleError("Pick pool play or Swiss as the source.");
  if (input.entry.from < 1 || input.entry.to < input.entry.from) throw new ScheduleError("Check the places: “from” must be ≤ “to”.");
  const seeding = input.seeding ?? "fixed";
  const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
  const entry = t?.settings.advanceBestThirds ? input.entry : { from: input.entry.from, to: input.entry.to };

  let slots: BracketSlot[] | null = null;
  let n: number;
  let poolName = (_id: number) => "";
  if (source.type === "pool") {
    const pr = await poolResults(tx, tournamentId, source);
    poolName = (id) => pr.results.find((p) => p.poolId === id)?.poolName ?? "?";
    if (seeding === "fixed") {
      slots = fixedSlotsFromPools(
        pr.results.map((p) => ({ poolId: p.poolId, poolName: p.poolName, size: p.rows.length })),
        entry,
      );
      n = slots.length;
    } else {
      n = bracketEntrantCount(pr.sizes, entry);
    }
  } else {
    const [c] = await tx.select({ n: sql<number>`count(*)::int` }).from(bracketSeeds).where(eq(bracketSeeds.stageId, source.id));
    if (seeding === "fixed") {
      slots = fixedSlotsFromRanking(c?.n ?? 0, entry);
      n = slots.length;
    } else {
      n = Math.max(0, Math.min(entry.to, c?.n ?? 0) - entry.from + 1);
    }
  }
  if (n < 2) throw new ScheduleError(`Only ${n} team(s) would qualify — a bracket needs at least 2.`);

  const config: BracketStageConfig = { thirdPlace: input.thirdPlace, entry: input.entry, sourceStageId: source.id, seeding };
  const [stage] = await tx
    .insert(stages)
    .values({
      divisionId: source.divisionId,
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
  await tx.insert(bracketSeeds).values(
    Array.from({ length: n }, (_, i) => ({
      stageId: stage!.id,
      seed: i + 1,
      slot: slots?.[i] ?? null,
      label: slots ? slotLabel(slots[i]!, poolName, source.name) : "",
    })),
  );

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
 * - fixed: each auto line gets whoever is in its slot right now.
 * - ranked: lines are filled in ranking order, skipping manually placed teams.
 */
async function writeAutoSeeds(tx: Tx, tournamentId: number, bracket: Stage, resetManual: boolean, resolver?: Resolver) {
  const r0 = resolver ?? (await buildResolver(tx, tournamentId));
  const computed0 = await computedSeeds(tx, tournamentId, bracket, r0);
  const rows = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, bracket.id)).orderBy(asc(bracketSeeds.seed));
  // A line gets its team only once the results behind it are final: no projected matchups.
  // Until then the line shows its source ("3rd Swiss", "1st Pool A").
  const cfg0 = bracket.config as BracketStageConfig;
  const settled = (seed: number) => {
    if (cfg0.seeding !== "fixed") return computed0.complete;
    const slot = rows.find((x) => x.seed === seed)?.slot;
    return slot ? r0.decided(slot, { divisionId: bracket.divisionId, defaultStageId: cfg0.sourceStageId }) : true;
  };
  const seeds = computed0.seeds.map((c, i) => (c.teamId !== null && !settled(i + 1) ? { ...c, teamId: null } : c));
  const manualTeams = new Map(
    (resetManual ? [] : rows.filter((r) => r.source === "manual" && r.teamId)).map((r) => [r.teamId!, r.seed] as const),
  );
  const fixed = (bracket.config as BracketStageConfig).seeding === "fixed";
  const queue = seeds.filter((s) => s.teamId === null || !manualTeams.has(s.teamId));
  for (const r of rows) {
    const computed = seeds[r.seed - 1];
    if (!resetManual && r.source === "manual") {
      if (computed && r.label !== computed.label) {
        await tx.update(bracketSeeds).set({ label: computed.label }).where(and(eq(bracketSeeds.stageId, bracket.id), eq(bracketSeeds.seed, r.seed)));
      }
      continue;
    }
    let next: { teamId: number | null; label: string; note: string };
    if (fixed) {
      const held = computed?.teamId != null ? manualTeams.get(computed.teamId) : undefined;
      next = {
        teamId: held === undefined ? (computed?.teamId ?? null) : null,
        label: computed?.label ?? r.label,
        note: held === undefined ? (computed?.note ?? "") : `${computed?.note ?? ""} — that team was placed at seed ${held} by hand`,
      };
    } else {
      // Same seed position if possible, otherwise the next unused computed team.
      let pick = computed && computed.teamId !== null && !manualTeams.has(computed.teamId) ? computed : undefined;
      if (pick) queue.splice(queue.indexOf(pick), 1);
      else pick = queue.shift();
      next = { teamId: pick?.teamId ?? null, label: computed?.label ?? pick?.label ?? "", note: pick?.note ?? "" };
    }
    if (next.teamId !== r.teamId || next.label !== r.label || next.note !== r.note || r.source !== "auto") {
      await tx
        .update(bracketSeeds)
        .set({ ...next, source: "auto" })
        .where(and(eq(bracketSeeds.stageId, bracket.id), eq(bracketSeeds.seed, r.seed)));
    }
  }
}

/**
 * Fixed-slot brackets: tie a bracket line to a different finishing place. If another line already
 * has that place, the two lines swap places. The line goes back to automatic.
 */
export async function setSlot(tx: Tx, tournamentId: number, stageId: number, seed: number, slot: BracketSlot) {
  const b = await stageIn(tx, tournamentId, stageId);
  if (b.type !== "bracket" || (b.config as BracketStageConfig).seeding !== "fixed") throw new ScheduleError("Not a fixed-slot bracket.");
  const rows = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, stageId));
  const target = rows.find((r) => r.seed === seed);
  if (!target) throw new ScheduleError("Seed not found.");
  const same = (x: BracketSlot | null) => !!x && JSON.stringify(x) === JSON.stringify(slot);
  const holder = rows.find((r) => r.seed !== seed && same(r.slot));
  if (holder) {
    await tx
      .update(bracketSeeds)
      .set({ slot: target.slot, source: "auto" })
      .where(and(eq(bracketSeeds.stageId, stageId), eq(bracketSeeds.seed, holder.seed)));
  }
  await tx
    .update(bracketSeeds)
    .set({ slot, source: "auto" })
    .where(and(eq(bracketSeeds.stageId, stageId), eq(bracketSeeds.seed, seed)));
  await writeAutoSeeds(tx, tournamentId, b, false);
  await propagateBrackets(tx, tournamentId);
  return holder?.seed ?? null;
}

/**
 * Bring every bracket up to date:
 * - Until a bracket's first match starts, its automatic seeds follow the live standings
 *   (so the public "projected" path is always current). After that, seeds freeze and changes in
 *   standings are offered on the Brackets tab instead.
 * - Teams flow from seeds and results into later rounds; played matches that no longer match are flagged.
 */
export async function propagateBrackets(tx: Tx, tournamentId: number) {
  const later = (await stagesOf(tx, tournamentId)).filter((s) => s.type !== "pool");
  if (!later.length) return;
  // One resolver per pass: standings and final results don't change while teams flow forward.
  const r = await buildResolver(tx, tournamentId);
  for (const b of later) {
    if (b.type === "bracket" && !(await bracketStarted(tx, b.id))) await writeAutoSeeds(tx, tournamentId, b, false, r);
    const ms = await tx.select().from(matches).where(eq(matches.stageId, b.id));
    if (b.type === "swiss" && !ms.some((m) => m.workSource)) continue;
    const seeds = b.type === "bracket" ? await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, b.id)) : [];
    const seedTeam = new Map(seeds.map((s) => [s.seed, s.teamId]));
    const formatOf = new Map(r.stages.map((s) => [s.id, s.matchFormat]));
    const state = (m: typeof matches.$inferSelect) => ({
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
      matchFormat: m.matchFormat ?? formatOf.get(m.stageId) ?? null,
    });
    const defaultStageId = (b.config as BracketStageConfig).sourceStageId ?? null;
    const updates = resolveBracket(ms.map(state), seedTeam, b.matchFormat, {
      others: r.matches.filter((m) => m.stageId !== b.id).map(state),
      // Refs too: only a settled source names a team (no projected work teams).
      slotTeam: (slot) => (r.decided(slot, { divisionId: b.divisionId, defaultStageId }) ? r.resolve(slot, { divisionId: b.divisionId, defaultStageId }).teamId : null),
    });
    for (const u of updates) {
      // Swiss teams are set by the draw; only their refs follow sources.
      const set =
        b.type === "swiss"
          ? { workTeamId: u.workTeamId }
          : { teamAId: u.teamAId, teamBId: u.teamBId, workTeamId: u.workTeamId, needsReview: u.needsReview, reviewReason: u.reviewReason };
      await tx.update(matches).set(set).where(eq(matches.id, u.id));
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

export async function createSwissStage(
  tx: Tx,
  tournamentId: number,
  input: { divisionId: number; rounds: number; format: MatchFormat; name?: string },
) {
  const div = await divisionIn(tx, tournamentId, input.divisionId);
  const all = await stagesOf(tx, tournamentId);
  const mine = all.filter((s) => s.divisionId === div.id);
  if (mine.some((s) => s.type === "swiss")) throw new ScheduleError("This division already has a Swiss stage.");
  const pool = mine.find((s) => s.type === "pool");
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
  const srcId = (s.config as SwissStageConfig).sourceStageId;
  if (!srcId) throw new ScheduleError("This Swiss stage takes its entry from seed lines, not pool standings.");
  const pool = await stageIn(tx, tournamentId, srcId);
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
    if (!cfg.sourceStageId) throw new ScheduleError("This Swiss stage uses the draw workflow.");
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


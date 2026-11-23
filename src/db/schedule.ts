// Schedule persistence. Takes a transaction so it can be shared by server actions and the seed
// script (deliberately no "server-only" import and no module-level DB connection).
import { and, asc, eq, inArray, isNotNull, max, sql } from "drizzle-orm";
import type { Tx } from "./client";
import { bracketSeeds, courts, divisions, matches, pools, poolTeams, stages, teams, tournaments } from "./schema";
import { planPoolStage } from "@/engine/schedule";
import { estimateSchedule, stageGraph } from "@/engine/queue";
import { getSiteSettings } from "./site";
import type { BracketSlot, BracketStageConfig, PoolStageConfig, SlotSource, SwissStageConfig } from "@/engine/types";

type MatchRow = typeof matches.$inferSelect;
import { zonedToUtc } from "@/lib/time";
import { waveMatchCounts, type FormatPlan, type PlanSwiss } from "@/engine/plan";

export class ScheduleError extends Error {}

export async function stageIdsOf(tx: Tx, tournamentId: number) {
  const rows = await tx
    .select({ id: stages.id })
    .from(stages)
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(eq(divisions.tournamentId, tournamentId));
  return rows.map((r) => r.id);
}

/** A division's pool stage (the first division's when no division is given). */
export async function poolStageFor(tx: Tx, tournamentId: number, divisionId?: number | null) {
  const [row] = await tx
    .select({ stage: stages })
    .from(stages)
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(
      and(
        eq(divisions.tournamentId, tournamentId),
        eq(stages.type, "pool"),
        divisionId ? eq(divisions.id, divisionId) : undefined,
      ),
    )
    .orderBy(asc(divisions.sortOrder), asc(divisions.id), asc(stages.sortOrder))
    .limit(1);
  return row?.stage ?? null;
}

/** Stage dependency graph for a tournament (which stage seeds which). */
export async function stageGraphOf(tx: Tx, tournamentId: number) {
  const rows = await tx
    .select({ id: stages.id, type: stages.type, config: stages.config })
    .from(stages)
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(eq(divisions.tournamentId, tournamentId));
  return stageGraph(
    rows.map((r) => ({
      id: r.id,
      sourceStageId: r.type === "pool" ? null : ((r.config as { sourceStageId?: number }).sourceStageId ?? null),
      sources: r.type === "pool" ? [] : ((r.config as { dependsOn?: number[] | null }).dependsOn ?? []),
    })),
  );
}

/** Feeder match ids for a match (bracket winner/loser sources). */
export function feedersOf(m: { teamASource: SlotSource | null; teamBSource: SlotSource | null }): number[] {
  return [m.teamASource, m.teamBSource]
    .filter((x): x is Extract<SlotSource, { kind: "winner" | "loser" }> => !!x && (x.kind === "winner" || x.kind === "loser"))
    .map((x) => x.matchId);
}

/**
 * Recompute every match's estimated start from court queues, bracket feeders and stage order.
 * Call after any schedule or score change.
 */
export async function recomputeEstimates(tx: Tx, tournamentId: number) {
  const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
  if (!t) return;
  const stageIds = await stageIdsOf(tx, tournamentId);
  if (stageIds.length === 0) return;
  const rows = await tx
    .select({ m: matches, stageStart: stages.startsAt })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .where(inArray(matches.stageId, stageIds));
  const { ancestors } = await stageGraphOf(tx, tournamentId);
  const lineFeeders = await slotLineFeeders(tx, stageIds, rows.map((r) => r.m));
  // Brackets whose lines name their sources wait for those matches only, not for whole stages.
  for (const id of lineFeeders.stages) ancestors.set(id, []);

  const est = estimateSchedule(
    rows.map((r) => ({
      id: r.m.id,
      status: r.m.status,
      actualStart: r.m.actualStart,
      actualEnd: r.m.actualEnd,
      notBefore: r.m.notBefore,
      stageStart: r.stageStart,
      courtId: r.m.courtId,
      queueOrder: r.m.queueOrder,
      stageId: r.m.stageId,
      feeders: [...feedersOf(r.m), ...(lineFeeders.byMatch.get(r.m.id) ?? [])],
      minutes: r.m.minutes,
    })),
    (await getSiteSettings(tx)).defaultMatchMinutes,
    undefined,
    ancestors,
  );
  for (const r of rows) {
    const next = est.get(r.m.id)?.start ?? null;
    if ((next?.getTime() ?? null) !== (r.m.estStart?.getTime() ?? null)) {
      await tx.update(matches).set({ estStart: next }).where(eq(matches.id, r.m.id));
    }
  }
}

/**
 * For brackets whose lines come from named sources (fixed lines), the matches each first-round
 * match waits on: a pool place waits on that pool, a cross-pool pick on the whole pool stage, a
 * match result on that match, and a Swiss rank on the Swiss — except the bottom places of a
 * Swiss with elimination, which are settled once the eliminated teams stop (e.g. 13th–16th of
 * 16 at 2 losses are the 0-2 teams, known after round 2).
 */
export async function slotLineFeeders(tx: Tx, stageIds: number[], ms: MatchRow[]) {
  const byMatch = new Map<number, number[]>();
  const handled = new Set<number>();
  if (!stageIds.length) return { byMatch, stages: handled };
  const stageRows = await tx.select().from(stages).where(inArray(stages.id, stageIds));
  const fixed = stageRows.filter((s) => s.type === "bracket" && (s.config as BracketStageConfig).seeding === "fixed");
  if (!fixed.length) return { byMatch, stages: handled };
  const seedRows = await tx.select().from(bracketSeeds).where(inArray(bracketSeeds.stageId, fixed.map((s) => s.id)));
  const swissEntry = new Map<number, number>();
  for (const s of stageRows.filter((x) => x.type === "swiss")) {
    const cfg = s.config as SwissStageConfig;
    swissEntry.set(s.id, cfg.entry?.length ?? ms.filter((m) => m.stageId === s.id && m.round === 1).length * 2);
  }
  const feedersOfSlot = (slot: BracketSlot, defaultStage: number | null): number[] | null => {
    switch (slot.kind) {
      case "seed":
      case "team":
        return [];
      case "result":
        return [slot.matchId];
      case "place":
        return ms.filter((m) => m.poolId === slot.poolId).map((m) => m.id);
      case "bestOf": {
        const sid = slot.stageId ?? defaultStage;
        return sid ? ms.filter((m) => m.stageId === sid).map((m) => m.id) : null;
      }
      case "rank": {
        const sid = slot.stageId ?? defaultStage;
        const st = stageRows.find((x) => x.id === sid);
        if (!st) return null;
        const cfg = st.config as SwissStageConfig;
        const own = ms.filter((m) => m.stageId === st.id);
        const n = swissEntry.get(st.id) ?? 0;
        const L = cfg.eliminateAtLosses ?? 0;
        const bottom = L > 0 && cfg.pairing === "draw" && cfg.rounds > L ? Math.floor(n / 2 ** L) : 0;
        if (bottom && slot.place > n - bottom) return own.filter((m) => m.round <= L).map((m) => m.id);
        return own.map((m) => m.id);
      }
    }
  };
  for (const st of fixed) {
    const cfg = st.config as BracketStageConfig;
    const lines = new Map(seedRows.filter((r) => r.stageId === st.id).map((r) => [r.seed, r.slot]));
    const per = new Map<number, number[]>();
    let ok = true;
    for (const m of ms.filter((x) => x.stageId === st.id)) {
      const f: number[] = [];
      for (const src of [m.teamASource, m.teamBSource]) {
        if (src?.kind !== "seed") continue;
        const slot = lines.get(src.seed);
        const got = slot ? feedersOfSlot(slot, cfg.sourceStageId ?? null) : null;
        if (got === null) ok = false;
        else f.push(...got);
      }
      if (f.length) per.set(m.id, f);
    }
    if (!ok) continue;
    handled.add(st.id);
    for (const [id, f] of per) byMatch.set(id, f);
  }
  return { byMatch, stages: handled };
}

/** Default stage start: 8:00 AM on the tournament's first day, in its time zone. */
export function defaultStageStart(t: { startDate: string; timezone: string }) {
  return zonedToUtc(`${t.startDate}T08:00`, t.timezone);
}

/**
 * Create the round-robin matches for every pool in a division and place them on court queues.
 * `courtIds` limits which courts the division uses (default: the division's usual courts, or all).
 * On a court that already has pool play from another division, these matches follow it.
 */
export async function generatePoolSchedule(
  tx: Tx,
  tournamentId: number,
  divisionId?: number | null,
  courtIds?: number[] | null,
): Promise<number> {
  const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
  if (!t) throw new ScheduleError("Tournament not found.");
  const stage = await poolStageFor(tx, tournamentId, divisionId);
  if (!stage) throw new ScheduleError("No pool stage found.");
  const [existing] = await tx.select({ n: sql<number>`count(*)::int` }).from(matches).where(eq(matches.stageId, stage.id));
  if ((existing?.n ?? 0) > 0) throw new ScheduleError("A pool schedule already exists. Clear it first.");

  const poolRows = await tx.select().from(pools).where(eq(pools.stageId, stage.id)).orderBy(asc(pools.sortOrder), asc(pools.id));
  if (poolRows.length === 0) throw new ScheduleError("There are no pools.");
  const members = await tx
    .select()
    .from(poolTeams)
    .where(inArray(poolTeams.poolId, poolRows.map((p) => p.id)))
    .orderBy(asc(poolTeams.position), asc(poolTeams.teamId));
  const allCourts = await tx.select().from(courts).where(eq(courts.tournamentId, tournamentId)).orderBy(asc(courts.sortOrder), asc(courts.id));
  const [div] = await tx.select().from(divisions).where(eq(divisions.id, stage.divisionId));
  const wanted = courtIds?.length ? courtIds : div?.courtIds?.length ? div.courtIds : null;
  const courtRows = wanted ? allCourts.filter((c) => wanted.includes(c.id)) : allCourts;
  if (courtRows.length === 0) throw new ScheduleError("Add at least one court first.");

  const small = poolRows.filter((p) => members.filter((m) => m.poolId === p.id).length < 2);
  if (small.length) throw new ScheduleError(`${small.map((p) => p.name).join(", ")} need at least 2 teams.`);

  if (!stage.startsAt) {
    await tx.update(stages).set({ startsAt: defaultStageStart(t) }).where(eq(stages.id, stage.id));
  }

  const config = stage.config as PoolStageConfig;
  const stageIds = await stageIdsOf(tx, tournamentId);
  const [maxNum] = await tx.select({ n: max(matches.number) }).from(matches).where(inArray(matches.stageId, stageIds));

  // On each court, new pool matches go after any pool play already there (another division) and
  // before later stages (brackets, Swiss), which shift back.
  const poolStageIds = (
    await tx
      .select({ id: stages.id })
      .from(stages)
      .innerJoin(divisions, eq(divisions.id, stages.divisionId))
      .where(and(eq(divisions.tournamentId, tournamentId), eq(stages.type, "pool")))
  ).map((r) => r.id);
  const offsetLive = new Map<number, number>();
  const offsetPlanned = new Map<number, number>();
  for (const c of courtRows) {
    const [a] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(matches)
      .where(and(eq(matches.courtId, c.id), inArray(matches.stageId, poolStageIds)));
    const [b] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(matches)
      .where(and(eq(matches.plannedCourtId, c.id), inArray(matches.stageId, poolStageIds)));
    offsetLive.set(c.id, a?.n ?? 0);
    offsetPlanned.set(c.id, b?.n ?? 0);
  }
  const plan = planPoolStage(
    poolRows.map((p) => ({ poolId: p.id, teams: members.filter((m) => m.poolId === p.id).map((m) => m.teamId) })),
    courtRows.length,
    { roundRobin: config.roundRobin, matchesPerTeam: config.matchesPerTeam, firstNumber: (maxNum?.n ?? 0) + 1 },
  );
  if (plan.length === 0) throw new ScheduleError("No matches to schedule.");

  await tx.insert(matches).values(
    plan.map((s) => ({
      stageId: stage.id,
      poolId: s.poolId,
      number: s.number,
      round: s.round,
      teamAId: s.a,
      teamBId: s.b,
      teamASource: { kind: "team" as const },
      teamBSource: { kind: "team" as const },
      workTeamId: s.work,
      courtId: courtRows[s.courtIndex]!.id,
      queueOrder: s.queueOrder + offsetLive.get(courtRows[s.courtIndex]!.id)!,
      plannedCourtId: courtRows[s.courtIndex]!.id,
      plannedQueueOrder: s.queueOrder + offsetPlanned.get(courtRows[s.courtIndex]!.id)!,
    })),
  );
  // Shift anything already queued on these courts (e.g. later stages) behind the pool matches.
  const poolCountByCourt = new Map<number, number>();
  for (const s of plan) {
    const cid = courtRows[s.courtIndex]!.id;
    poolCountByCourt.set(cid, (poolCountByCourt.get(cid) ?? 0) + 1);
  }
  for (const [cid, n] of poolCountByCourt) {
    await tx
      .update(matches)
      .set({ queueOrder: sql`${matches.queueOrder} + ${n}` })
      .where(
        and(
          eq(matches.courtId, cid),
          sql`${matches.stageId} <> ${stage.id}`,
          isNotNull(matches.queueOrder),
          sql`${matches.queueOrder} >= ${offsetLive.get(cid)!}`,
        ),
      );
    await tx
      .update(matches)
      .set({ plannedQueueOrder: sql`${matches.plannedQueueOrder} + ${n}` })
      .where(
        and(
          eq(matches.plannedCourtId, cid),
          sql`${matches.stageId} <> ${stage.id}`,
          isNotNull(matches.plannedQueueOrder),
          sql`${matches.plannedQueueOrder} >= ${offsetPlanned.get(cid)!}`,
        ),
      );
  }
  await recomputeEstimates(tx, tournamentId);
  return plan.length;
}

/** Delete the pool schedule. Refuses once any pool match has started or has scores. */
export async function clearPoolSchedule(tx: Tx, tournamentId: number, divisionId?: number | null): Promise<number> {
  const stage = await poolStageFor(tx, tournamentId, divisionId);
  if (!stage) throw new ScheduleError("No pool stage found.");
  const [played] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(matches)
    .where(and(eq(matches.stageId, stage.id), sql`(${matches.status} <> 'scheduled' or jsonb_array_length(${matches.sets}) > 0)`));
  if ((played?.n ?? 0) > 0) {
    throw new ScheduleError(`${played!.n} pool match(es) already have scores or have started, so the schedule can't be cleared.`);
  }
  const deleted = await tx.delete(matches).where(eq(matches.stageId, stage.id)).returning({ id: matches.id });
  await compactQueues(tx, tournamentId);
  await recomputeEstimates(tx, tournamentId);
  return deleted.length;
}

/**
 * Renumber queue positions 0..n-1 on every court, preserving order — for both the live queues and
 * the computed ("planned") queues that Reset restores.
 */
export async function compactQueues(tx: Tx, tournamentId: number, onlyCourts?: (number | null)[]) {
  const courtIds = onlyCourts?.filter((c): c is number => c !== null) ??
    (await tx.select({ id: courts.id }).from(courts).where(eq(courts.tournamentId, tournamentId))).map((c) => c.id);
  for (const cid of courtIds) {
    const list = await tx.select({ id: matches.id, q: matches.queueOrder }).from(matches).where(eq(matches.courtId, cid)).orderBy(asc(matches.queueOrder), asc(matches.id));
    for (let i = 0; i < list.length; i++) {
      if (list[i]!.q !== i) await tx.update(matches).set({ queueOrder: i }).where(eq(matches.id, list[i]!.id));
    }
    const planned = await tx
      .select({ id: matches.id, q: matches.plannedQueueOrder })
      .from(matches)
      .where(eq(matches.plannedCourtId, cid))
      .orderBy(asc(matches.plannedQueueOrder), asc(matches.id));
    for (let i = 0; i < planned.length; i++) {
      if (planned[i]!.q !== i) await tx.update(matches).set({ plannedQueueOrder: i }).where(eq(matches.id, planned[i]!.id));
    }
  }
}

/**
 * Keep the "moved by hand" flag honest: a court whose matches are back in exactly their computed
 * order (and nothing from elsewhere) has its flags cleared; a match sitting on a different court
 * than computed is always flagged.
 */
export async function refreshMovedFlags(tx: Tx, tournamentId: number) {
  const stageIds = await stageIdsOf(tx, tournamentId);
  if (!stageIds.length) return;
  const rows = await tx.select().from(matches).where(inArray(matches.stageId, stageIds));
  const byCourt = new Map<number, typeof rows>();
  for (const r of rows) if (r.courtId !== null) byCourt.set(r.courtId, [...(byCourt.get(r.courtId) ?? []), r]);
  const pristine = new Set<number>();
  for (const [cid, list] of byCourt) {
    const actual = list.slice().sort((a, b) => (a.queueOrder ?? 0) - (b.queueOrder ?? 0)).map((m) => m.id);
    const planned = rows
      .filter((m) => m.plannedCourtId === cid)
      .sort((a, b) => (a.plannedQueueOrder ?? 0) - (b.plannedQueueOrder ?? 0))
      .map((m) => m.id);
    if (actual.length === planned.length && actual.every((id, i) => id === planned[i])) pristine.add(cid);
  }
  for (const r of rows) {
    const offCourt = r.plannedCourtId !== null && r.courtId !== r.plannedCourtId;
    const want = offCourt ? true : r.courtId !== null && pristine.has(r.courtId) ? false : !!r.overrides.court;
    if (want !== !!r.overrides.court) {
      await tx.update(matches).set({ overrides: { ...r.overrides, court: want } }).where(eq(matches.id, r.id));
    }
  }
}

/** Put every match back where the scheduler computed it. Pinned times and team edits are kept. */
export async function resetToComputed(tx: Tx, tournamentId: number): Promise<number> {
  const stageIds = await stageIdsOf(tx, tournamentId);
  if (!stageIds.length) return 0;
  const rows = await tx.select().from(matches).where(inArray(matches.stageId, stageIds));
  let moved = 0;
  for (const r of rows) {
    if (r.plannedCourtId === null) continue;
    const changed = r.courtId !== r.plannedCourtId || r.queueOrder !== r.plannedQueueOrder || r.overrides.court;
    if (!changed) continue;
    if (r.overrides.court || r.courtId !== r.plannedCourtId) moved++;
    await tx
      .update(matches)
      .set({ courtId: r.plannedCourtId, queueOrder: r.plannedQueueOrder, overrides: { ...r.overrides, court: false } })
      .where(eq(matches.id, r.id));
  }
  await compactQueues(tx, tournamentId);
  await refreshMovedFlags(tx, tournamentId);
  await recomputeEstimates(tx, tournamentId);
  return moved;
}

async function matchInTournament(tx: Tx, tournamentId: number, matchId: number) {
  const [row] = await tx
    .select({ m: matches })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(and(eq(matches.id, matchId), eq(divisions.tournamentId, tournamentId)));
  if (!row) throw new ScheduleError("Match not found.");
  return row.m;
}

/**
 * Move a match to a court queue, before `beforeMatchId` (or to the end when null).
 * `courtId` null takes it off the courts entirely.
 */
export async function moveMatch(
  tx: Tx,
  tournamentId: number,
  matchId: number,
  courtId: number | null,
  beforeMatchId: number | null,
) {
  const m = await matchInTournament(tx, tournamentId, matchId);
  if (courtId !== null) {
    const [c] = await tx.select().from(courts).where(and(eq(courts.id, courtId), eq(courts.tournamentId, tournamentId)));
    if (!c) throw new ScheduleError("Court not found.");
  }
  const target =
    courtId === null
      ? []
      : (await tx.select({ id: matches.id }).from(matches).where(eq(matches.courtId, courtId)).orderBy(asc(matches.queueOrder), asc(matches.id)))
          .map((r) => r.id)
          .filter((id) => id !== matchId);
  const at = beforeMatchId === null ? target.length : target.indexOf(beforeMatchId);
  target.splice(at < 0 ? target.length : at, 0, matchId);

  await tx
    .update(matches)
    .set({ courtId, queueOrder: courtId === null ? null : target.indexOf(matchId), overrides: { ...m.overrides, court: true } })
    .where(eq(matches.id, matchId));
  for (let i = 0; i < target.length; i++) {
    if (target[i] !== matchId) await tx.update(matches).set({ queueOrder: i }).where(eq(matches.id, target[i]!));
  }
  if (m.courtId !== null && m.courtId !== courtId) await compactQueues(tx, tournamentId, [m.courtId]);
  await refreshMovedFlags(tx, tournamentId);
  await recomputeEstimates(tx, tournamentId);
}

export interface MatchEdit {
  teamAId: number | null;
  teamBId: number | null;
  workTeamId: number | null;
  notBefore: Date | null;
  /** Expected length; null = site default; undefined = leave as is. */
  minutes?: number | null;
}

/** Manual override of a match's teams, work team, or pinned time. */
export async function updateMatchDetails(tx: Tx, tournamentId: number, matchId: number, edit: MatchEdit) {
  const m = await matchInTournament(tx, tournamentId, matchId);
  const ids = [edit.teamAId, edit.teamBId, edit.workTeamId].filter((x): x is number => x !== null);
  if (ids.length) {
    const found = await tx.select({ id: teams.id }).from(teams).where(and(inArray(teams.id, ids), eq(teams.tournamentId, tournamentId)));
    if (found.length !== new Set(ids).size) throw new ScheduleError("Unknown team.");
  }
  if (edit.teamAId !== null && edit.teamAId === edit.teamBId) throw new ScheduleError("A team can't play itself.");
  const teamsChanged = edit.teamAId !== m.teamAId || edit.teamBId !== m.teamBId;
  await tx
    .update(matches)
    .set({
      teamAId: edit.teamAId,
      teamBId: edit.teamBId,
      workTeamId: edit.workTeamId,
      notBefore: edit.notBefore,
      ...(edit.minutes !== undefined ? { minutes: edit.minutes } : {}),
      overrides: {
        ...m.overrides,
        ...(teamsChanged ? { teams: true } : {}),
        ...(edit.workTeamId !== m.workTeamId ? { work: true } : {}),
        time: edit.notBefore !== null,
      },
    })
    .where(eq(matches.id, matchId));
  await recomputeEstimates(tx, tournamentId);
}

/** Renumber all matches M1..Mn in estimated time order (then court order). */
/**
 * Number every match in time order (then court order). Swiss rounds that aren't drawn yet get
 * numbers reserved at their planned wave times, so a later draw slots in without renumbering
 * the day ("M14" stays M14 on printed sheets). Reservations live on the Swiss stage config.
 */
export async function renumberMatches(tx: Tx, tournamentId: number) {
  const all = await tx.select().from(stages).innerJoin(divisions, eq(divisions.id, stages.divisionId)).where(eq(divisions.tournamentId, tournamentId));
  if (!all.length) return;
  const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
  const courtRows = await tx.select({ id: courts.id, sortOrder: courts.sortOrder }).from(courts).where(eq(courts.tournamentId, tournamentId));
  const courtOrder = new Map(courtRows.map((c) => [c.id, c.sortOrder]));
  const rows = await tx
    .select({ id: matches.id, number: matches.number, stageId: matches.stageId, round: matches.round, estStart: matches.estStart, courtId: matches.courtId })
    .from(matches)
    .where(inArray(matches.stageId, all.map((x) => x.stages.id)));

  type Entry = { at: number; court: number; tie: number; match?: number; reserve?: { stageId: number; key: string } };
  const entries: Entry[] = rows.map((m) => ({ at: m.estStart?.getTime() ?? Infinity, court: m.courtId ? (courtOrder.get(m.courtId) ?? 999) : 999, tie: m.id, match: m.id }));
  for (const { stages: st, divisions: div } of all) {
    if (st.type !== "swiss" || !t) continue;
    const cfg = st.config as SwissStageConfig;
    const block = (div.formatBuilt as FormatPlan | null)?.blocks.find((b): b is PlanSwiss => b.id === cfg.planBlock && b.kind === "swiss");
    if (!block) continue;
    for (let r = 1; r <= block.rounds.length; r++) {
      if (rows.some((m) => m.stageId === st.id && m.round === r)) continue; // already drawn
      const counts = waveMatchCounts(block, r);
      cfg.roundConfigs?.[r - 1]?.waves?.forEach((w, wi) => {
        const start = w.schedule?.start ? zonedToUtc(w.schedule.start.includes("T") ? w.schedule.start : `${t.startDate}T${w.schedule.start}`, t.timezone) : null;
        const cs = w.schedule?.courtIds ?? [];
        for (let i = 0; i < (counts[wi] ?? 0); i++)
          entries.push({ at: start?.getTime() ?? Infinity, court: cs.length ? (courtOrder.get(cs[i % cs.length]!) ?? 999) : 999, tie: 1e12 + i, reserve: { stageId: st.id, key: `${r}:${wi}` } });
      });
    }
  }
  entries.sort((a, b) => a.at - b.at || a.court - b.court || a.tie - b.tie);
  const reserved = new Map<number, Record<string, number[]>>();
  const numberOf = new Map(rows.map((m) => [m.id, m.number]));
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (e.match !== undefined) {
      if (numberOf.get(e.match) !== i + 1) await tx.update(matches).set({ number: i + 1 }).where(eq(matches.id, e.match));
    } else if (e.reserve) {
      const r = reserved.get(e.reserve.stageId) ?? {};
      (r[e.reserve.key] ??= []).push(i + 1);
      reserved.set(e.reserve.stageId, r);
    }
  }
  for (const { stages: st } of all) {
    if (st.type !== "swiss") continue;
    const cfg = st.config as SwissStageConfig;
    const next = reserved.get(st.id) ?? null;
    if (JSON.stringify(cfg.reservedNumbers ?? null) !== JSON.stringify(next)) await tx.update(stages).set({ config: { ...cfg, reservedNumbers: next } }).where(eq(stages.id, st.id));
  }
}

/** True once any match in the tournament has a score or has started. */
export async function anyScored(tx: Tx, tournamentId: number) {
  const ids = await stageIdsOf(tx, tournamentId);
  if (!ids.length) return false;
  const [r] = await tx
    .select({ id: matches.id })
    .from(matches)
    .where(and(inArray(matches.stageId, ids), sql`(${matches.status} <> 'scheduled' or jsonb_array_length(${matches.sets}) > 0)`))
    .limit(1);
  return !!r;
}

export async function setStageStart(tx: Tx, tournamentId: number, stageId: number, startsAt: Date) {
  const ids = await stageIdsOf(tx, tournamentId);
  if (!ids.includes(stageId)) throw new ScheduleError("Stage not found.");
  await tx.update(stages).set({ startsAt }).where(eq(stages.id, stageId));
  await recomputeEstimates(tx, tournamentId);
}

// Score persistence: save with optimistic concurrency, audit every change, keep court times current.
// Takes a transaction; no "server-only" so the seed script can use it too.
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { Tx } from "./client";
import { divisions, matches, pools, scoreAudit, stages } from "./schema";
import { recomputeEstimates, ScheduleError } from "./schedule";
import { propagateBrackets } from "./brackets";
import type { SetScore } from "@/engine/types";
import { validateSets } from "@/engine/score";

export type MatchStatus = "scheduled" | "live" | "final";

export class VersionConflict extends Error {
  constructor(
    public current: { sets: SetScore[]; status: MatchStatus; version: number; by: string | null; at: Date | null },
  ) {
    super("Someone else saved this match first.");
  }
}

export interface SaveScoreInput {
  matchId: number;
  sets: SetScore[];
  status: MatchStatus;
  /** The version the editor loaded; the save fails if the match changed since. */
  expectedVersion: number;
  actor: string;
  reason?: string | null;
  now?: Date;
}

async function loadMatch(tx: Tx, tournamentId: number, matchId: number) {
  const [row] = await tx
    .select({ m: matches, format: stages.matchFormat })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(and(eq(matches.id, matchId), eq(divisions.tournamentId, tournamentId)))
    .for("update", { of: matches });
  if (!row) throw new ScheduleError("Match not found.");
  return row;
}

const same = (x: SetScore[], y: SetScore[]) => JSON.stringify(x) === JSON.stringify(y);

/**
 * Save a match's scores and status. Writes an audit row whenever scores or status change,
 * stamps real start/end times, flags post-final edits as "updated", and re-estimates court times.
 */
export async function saveScore(tx: Tx, tournamentId: number, input: SaveScoreInput) {
  const now = input.now ?? new Date();
  const { m, format: stageFormat } = await loadMatch(tx, tournamentId, input.matchId);
  const format = m.matchFormat ?? stageFormat;

  if (m.version !== input.expectedVersion) {
    const [last] = await tx
      .select({ actor: scoreAudit.actor, at: scoreAudit.at })
      .from(scoreAudit)
      .where(eq(scoreAudit.matchId, m.id))
      .orderBy(sql`${scoreAudit.id} desc`)
      .limit(1);
    throw new VersionConflict({ sets: m.sets, status: m.status, version: m.version, by: last?.actor ?? null, at: last?.at ?? null });
  }

  const sets = input.sets.filter((s) => !(s.a === 0 && s.b === 0));
  const { errors } = validateSets(sets, format);
  if (errors.length) throw new ScheduleError(errors.join(" "));
  if (input.status === "final" && sets.length === 0) throw new ScheduleError("Enter at least one set before marking final.");
  if (!m.teamAId || !m.teamBId) throw new ScheduleError("Both teams must be set before scoring.");

  const scoresChanged = !same(sets, m.sets);
  const statusChanged = input.status !== m.status;
  if (!scoresChanged && !statusChanged) return { match: m, changed: false };

  const patch: Partial<typeof matches.$inferInsert> = { sets, status: input.status, version: m.version + 1 };
  if (input.status === "scheduled") {
    patch.actualStart = null;
    patch.actualEnd = null;
  }
  if (input.status === "live") {
    patch.actualStart = m.actualStart ?? now;
    patch.actualEnd = null;
  }
  if (input.status === "final") {
    patch.actualStart = m.actualStart ?? null;
    patch.actualEnd = m.status === "final" && m.actualEnd ? m.actualEnd : now;
    patch.finalizedAt = m.finalizedAt ?? now;
  }
  // A change to an already-finalized result is a correction: flag it for the public "Updated" badge.
  if (m.finalizedAt && scoresChanged) patch.scoreChangedAt = now;
  if (input.status === "scheduled" && sets.length === 0) {
    patch.finalizedAt = null;
    patch.scoreChangedAt = null;
  }

  const [updated] = await tx.update(matches).set(patch).where(eq(matches.id, m.id)).returning();
  await tx.insert(scoreAudit).values({
    tournamentId,
    matchId: m.id,
    actor: input.actor,
    before: { sets: m.sets, status: m.status },
    after: { sets, status: input.status },
    reason: input.reason?.trim() || null,
    at: now,
  });
  // Results flow into brackets (and may flag already-played later matches), then times shift.
  await propagateBrackets(tx, tournamentId);
  await recomputeEstimates(tx, tournamentId);
  return { match: updated!, changed: true };
}

/** The next unplayed match on the same court, for "score the next one" after saving. */
export async function nextOnCourt(tx: Tx, courtId: number | null, queueOrder: number | null) {
  if (courtId === null || queueOrder === null) return null;
  const [row] = await tx
    .select({ id: matches.id, number: matches.number })
    .from(matches)
    .where(and(eq(matches.courtId, courtId), gt(matches.queueOrder, queueOrder), inArray(matches.status, ["scheduled", "live"])))
    .orderBy(asc(matches.queueOrder))
    .limit(1);
  return row ?? null;
}

/** Set (or clear, with null) the organizer's manual finishing order for a pool. */
export async function setPoolOverride(tx: Tx, tournamentId: number, poolId: number, order: number[] | null) {
  const [row] = await tx
    .select({ id: pools.id })
    .from(pools)
    .innerJoin(stages, eq(stages.id, pools.stageId))
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(and(eq(pools.id, poolId), eq(divisions.tournamentId, tournamentId)));
  if (!row) throw new ScheduleError("Pool not found.");
  await tx.update(pools).set({ rankOverride: order }).where(eq(pools.id, poolId));
  await propagateBrackets(tx, tournamentId);
}

// Undo for hand edits to the schedule: snapshot placement before each edit, restore on Undo.
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import type { Tx } from "./client";
import { matches, scheduleSnapshots } from "./schema";
import { recomputeEstimates, refreshMovedFlags, ScheduleError, stageIdsOf } from "./schedule";

const KEEP = 30;

/** Save the current placement of every match before a hand edit. */
export async function takeSnapshot(tx: Tx, tournamentId: number, actor: string, label: string) {
  const stageIds = await stageIdsOf(tx, tournamentId);
  const rows = stageIds.length ? await tx.select().from(matches).where(inArray(matches.stageId, stageIds)) : [];
  await tx.insert(scheduleSnapshots).values({
    tournamentId,
    actor,
    label,
    data: rows.map((m) => ({
      id: m.id,
      courtId: m.courtId,
      queueOrder: m.queueOrder,
      teamAId: m.teamAId,
      teamBId: m.teamBId,
      workTeamId: m.workTeamId,
      notBefore: m.notBefore?.toISOString() ?? null,
      minutes: m.minutes,
      overrides: m.overrides,
    })),
  });
  const keep = await tx
    .select({ id: scheduleSnapshots.id })
    .from(scheduleSnapshots)
    .where(eq(scheduleSnapshots.tournamentId, tournamentId))
    .orderBy(desc(scheduleSnapshots.id))
    .limit(KEEP);
  if (keep.length === KEEP) {
    await tx
      .delete(scheduleSnapshots)
      .where(and(eq(scheduleSnapshots.tournamentId, tournamentId), notInArray(scheduleSnapshots.id, keep.map((k) => k.id))));
  }
}

/**
 * Forget undo history. Called when the set of matches changes (schedule generated or cleared,
 * a stage created or deleted, a Swiss round added), since old snapshots no longer describe it.
 */
export async function clearSnapshots(tx: Tx, tournamentId: number) {
  await tx.delete(scheduleSnapshots).where(eq(scheduleSnapshots.tournamentId, tournamentId));
}

export async function latestSnapshot(tx: Tx, tournamentId: number) {
  const [s] = await tx
    .select({ id: scheduleSnapshots.id, label: scheduleSnapshots.label, actor: scheduleSnapshots.actor, at: scheduleSnapshots.at })
    .from(scheduleSnapshots)
    .where(eq(scheduleSnapshots.tournamentId, tournamentId))
    .orderBy(desc(scheduleSnapshots.id))
    .limit(1);
  return s ?? null;
}

/** Restore the most recent snapshot and drop it. Returns its label. */
export async function undoLast(tx: Tx, tournamentId: number): Promise<string> {
  const [s] = await tx
    .select()
    .from(scheduleSnapshots)
    .where(eq(scheduleSnapshots.tournamentId, tournamentId))
    .orderBy(desc(scheduleSnapshots.id))
    .limit(1);
  if (!s) throw new ScheduleError("Nothing to undo.");
  const stageIds = await stageIdsOf(tx, tournamentId);
  const current = stageIds.length ? await tx.select().from(matches).where(inArray(matches.stageId, stageIds)) : [];
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const r of s.data) {
    const m = byId.get(r.id);
    if (!m) continue;
    const notBefore = r.notBefore ? new Date(r.notBefore) : null;
    const same =
      m.courtId === r.courtId &&
      m.queueOrder === r.queueOrder &&
      m.teamAId === r.teamAId &&
      m.teamBId === r.teamBId &&
      m.workTeamId === r.workTeamId &&
      (m.notBefore?.getTime() ?? null) === (notBefore?.getTime() ?? null) &&
      (r.minutes === undefined || m.minutes === r.minutes) &&
      JSON.stringify(m.overrides) === JSON.stringify(r.overrides);
    if (same) continue;
    await tx
      .update(matches)
      .set({
        courtId: r.courtId,
        queueOrder: r.queueOrder,
        teamAId: r.teamAId,
        teamBId: r.teamBId,
        workTeamId: r.workTeamId,
        notBefore,
        ...(r.minutes !== undefined ? { minutes: r.minutes } : {}),
        overrides: r.overrides,
      })
      .where(eq(matches.id, r.id));
  }
  await tx.delete(scheduleSnapshots).where(eq(scheduleSnapshots.id, s.id));
  await refreshMovedFlags(tx, tournamentId);
  await recomputeEstimates(tx, tournamentId);
  return s.label;
}

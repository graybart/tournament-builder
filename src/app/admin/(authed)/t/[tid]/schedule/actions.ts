"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { tournaments } from "@/db/schema";
import { bump } from "@/db/mutate";
import { clearSnapshots, takeSnapshot, undoLast } from "@/db/snapshots";
import { courts, matches } from "@/db/schema";
import {
  ScheduleError,
  resetToComputed,
  clearPoolSchedule,
  generatePoolSchedule,
  moveMatch,
  renumberMatches,
  setStageStart,
  updateMatchDetails,
} from "@/db/schedule";
import { requireAdmin } from "@/lib/session";
import { LOCKED_MESSAGE, isLocked } from "@/lib/lock";
import { divisionFromForm } from "@/lib/division";
import { intOr, str, withFlash } from "@/lib/util";
import { zonedToUtc } from "@/lib/time";

export type ActionResult = { ok: true; message?: string } | { ok: false; message: string };

async function tournamentOr404(tid: number) {
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, tid));
  if (!t) throw new ScheduleError("Tournament not found.");
  return t;
}

/** Run a schedule mutation in a transaction, bump the revision, and turn ScheduleErrors into messages. */
async function run(tid: number, fn: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<string | void>): Promise<ActionResult> {
  await requireAdmin(tid);
  // Every schedule change goes through here; the event-day lock stops them all.
  if (await isLocked(tid)) return { ok: false, message: LOCKED_MESSAGE };
  try {
    await tournamentOr404(tid);
    const message = await db.transaction(async (tx) => {
      const msg = await fn(tx);
      await bump(tx, tid);
      return msg;
    });
    revalidatePath(`/admin/t/${tid}/schedule`);
    return { ok: true, message: message ?? undefined };
  } catch (e) {
    if (e instanceof ScheduleError) return { ok: false, message: e.message };
    throw e;
  }
}

// ----- form actions (redirect with a flash message) -----

async function formRun(formData: FormData, fn: Parameters<typeof run>[1]) {
  const tid = intOr(formData.get("tid"), 0);
  const res = await run(tid, fn);
  redirect(withFlash(`/admin/t/${tid}/schedule`, res.message ?? "Done.", res.ok ? "ok" : "error"));
}

export async function generateScheduleForm(formData: FormData) {
  await formRun(formData, async (tx) => {
    const tid = intOr(formData.get("tid"), 0);
    await clearSnapshots(tx, tid);
    const div = await divisionFromForm(formData, tid);
    const courtIds = formData.getAll("courtIds").map(Number).filter((n) => n > 0);
    if (!courtIds.length) throw new ScheduleError("Pick at least one court.");
    const n = await generatePoolSchedule(tx, tid, div?.id, courtIds);
    return `Generated ${n} pool matches.`;
  });
}

export async function clearScheduleForm(formData: FormData) {
  await formRun(formData, async (tx) => {
    const tid = intOr(formData.get("tid"), 0);
    await clearSnapshots(tx, tid);
    const div = await divisionFromForm(formData, tid);
    const n = await clearPoolSchedule(tx, tid, div?.id);
    return `Cleared ${n} pool matches.`;
  });
}

export async function renumberForm(formData: FormData) {
  await formRun(formData, async (tx) => {
    await renumberMatches(tx, intOr(formData.get("tid"), 0));
    return "Matches renumbered in time order.";
  });
}

export async function setStageStartForm(formData: FormData) {
  const tid = intOr(formData.get("tid"), 0);
  await formRun(formData, async (tx) => {
    const t = await tournamentOr404(tid);
    const local = str(formData.get("startsAt"));
    if (!local) throw new ScheduleError("Pick a start time.");
    await setStageStart(tx, tid, intOr(formData.get("stageId"), 0), zonedToUtc(local, t.timezone));
    return "Start time saved; estimated times updated.";
  });
}

// ----- client actions (return a result; the page refreshes via revalidatePath) -----

async function describeMove(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], matchId: number, courtId: number | null) {
  const [m] = await tx.select({ number: matches.number }).from(matches).where(eq(matches.id, matchId));
  const [c] = courtId ? await tx.select({ name: courts.name }).from(courts).where(eq(courts.id, courtId)) : [];
  return `Moved M${m?.number ?? "?"} ${c ? `on ${c.name}` : "off the courts"}`;
}

export async function moveMatchAction(
  tid: number,
  matchId: number,
  courtId: number | null,
  beforeMatchId: number | null,
): Promise<ActionResult> {
  const session = await requireAdmin(tid);
  return run(tid, async (tx) => {
    await takeSnapshot(tx, tid, session.name, await describeMove(tx, matchId, courtId));
    await moveMatch(tx, tid, matchId, courtId, beforeMatchId);
  });
}

export async function updateMatchAction(
  tid: number,
  matchId: number,
  edit: { teamAId: number | null; teamBId: number | null; workTeamId: number | null; notBefore: string | null; minutes?: number | null },
  /** When the edit dialog also changes the court, do both as one undoable step. */
  moveToCourt?: number | null,
): Promise<ActionResult> {
  const session = await requireAdmin(tid);
  return run(tid, async (tx) => {
    const t = await tournamentOr404(tid);
    const [m] = await tx.select({ number: matches.number, courtId: matches.courtId }).from(matches).where(eq(matches.id, matchId));
    await takeSnapshot(tx, tid, session.name, `Edited M${m?.number ?? "?"}`);
    await updateMatchDetails(tx, tid, matchId, {
      teamAId: edit.teamAId,
      teamBId: edit.teamBId,
      workTeamId: edit.workTeamId,
      notBefore: edit.notBefore ? zonedToUtc(edit.notBefore, t.timezone) : null,
      minutes: edit.minutes === undefined ? undefined : edit.minutes && edit.minutes > 0 ? Math.min(600, Math.round(edit.minutes)) : null,
    });
    if (moveToCourt !== undefined && moveToCourt !== m?.courtId) {
      await moveMatch(tx, tid, matchId, moveToCourt, null);
      return "Match updated and moved.";
    }
    return "Match updated.";
  });
}

export async function undoAction(tid: number): Promise<ActionResult> {
  await requireAdmin(tid);
  return run(tid, async (tx) => `Undone: ${await undoLast(tx, tid)}.`);
}

export async function resetScheduleAction(tid: number): Promise<ActionResult> {
  const session = await requireAdmin(tid);
  return run(tid, async (tx) => {
    await takeSnapshot(tx, tid, session.name, "Reset to computed schedule");
    const n = await resetToComputed(tx, tid);
    return n ? `Reset ${n} hand-moved match${n === 1 ? "" : "es"} to the computed schedule. Undo is available.` : "Already matches the computed schedule.";
  });
}

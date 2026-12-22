"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { eq } from "drizzle-orm";
import { divisions } from "@/db/schema";
import { getMatchForScoring, getTournament } from "@/db/queries";
import { formatTime } from "@/lib/time";
import { bump } from "@/db/mutate";
import { ScheduleError } from "@/db/schedule";
import { nextOnCourt, saveScore, setPoolOverride, VersionConflict, type MatchStatus } from "@/db/scores";
import { requireAdmin } from "@/lib/session";
import type { SetScore } from "@/engine/types";

export type SaveResult =
  | { ok: true; version: number; status: MatchStatus; changed: boolean; next: { id: number; number: number } | null }
  | {
      ok: false;
      message: string;
      conflict?: { sets: SetScore[]; status: MatchStatus; version: number; by: string | null; at: string | null };
    };

export async function saveScoreAction(
  tid: number,
  matchId: number,
  input: { sets: SetScore[]; status: MatchStatus; expectedVersion: number; reason?: string },
): Promise<SaveResult> {
  const session = await requireAdmin(tid);
  const sets = (Array.isArray(input.sets) ? input.sets : []).map((s) => ({ a: Math.trunc(Number(s.a)), b: Math.trunc(Number(s.b)) }));
  if (!["scheduled", "live", "final"].includes(input.status)) return { ok: false, message: "Bad status." };
  try {
    const res = await db.transaction(async (tx) => {
      const saved = await saveScore(tx, tid, {
        matchId,
        sets,
        status: input.status,
        expectedVersion: input.expectedVersion,
        actor: session.name,
        reason: input.reason,
      });
      if (saved.changed) await bump(tx, tid);
      const next = saved.match.status === "final" ? await nextOnCourt(tx, saved.match.courtId, saved.match.queueOrder) : null;
      return { ...saved, next };
    });
    revalidatePath(`/admin/t/${tid}`, "layout");
    return { ok: true, version: res.match.version, status: res.match.status, changed: res.changed, next: res.next };
  } catch (e) {
    if (e instanceof VersionConflict) {
      return {
        ok: false,
        message: e.message,
        conflict: { ...e.current, at: e.current.at?.toISOString() ?? null },
      };
    }
    if (e instanceof ScheduleError) return { ok: false, message: e.message };
    throw e;
  }
}

export async function setPoolOverrideAction(tid: number, poolId: number, order: number[] | null) {
  await requireAdmin(tid);
  try {
    await db.transaction(async (tx) => {
      await setPoolOverride(tx, tid, poolId, order && order.length ? order.map(Number) : null);
      await bump(tx, tid);
    });
    revalidatePath(`/admin/t/${tid}/format`);
    return { ok: true as const };
  } catch (e) {
    if (e instanceof ScheduleError) return { ok: false as const, message: e.message };
    throw e;
  }
}

/** Everything the score dialog needs for one match. */
export async function getScoreDialogAction(tid: number, matchId: number) {
  await requireAdmin(tid);
  const [t, row] = await Promise.all([getTournament(tid), getMatchForScoring(tid, matchId)]);
  if (!t || !row) return null;
  const { m, stage, court, pool } = row;
  const [div] = t.settings.multiDivision ? await db.select().from(divisions).where(eq(divisions.id, stage.divisionId)) : [];
  return {
    tid: t.id,
    slug: t.slug,
    courtId: m.courtId,
    liveScoreboards: !!t.settings.liveScoreboards,
    format: m.matchFormat ?? stage.matchFormat,
    match: {
      id: m.id,
      number: m.number,
      version: m.version,
      status: m.status,
      sets: m.sets,
      teamA: row.teamA,
      teamB: row.teamB,
      work: row.work,
      court: court?.name ?? "No court",
      label: (div ? `${div.code.trim() || div.name} · ` : "") + (pool?.name ?? stage.name) + (m.label ? ` · ${m.label}` : ""),
      time: formatTime(m.actualStart ?? m.estStart, t.timezone),
    },
  };
}
export type ScoreDialogData = NonNullable<Awaited<ReturnType<typeof getScoreDialogAction>>>;

"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { bump } from "@/db/mutate";
import { ScheduleError } from "@/db/schedule";
import { divisions } from "@/db/schema";
import { clearSnapshots } from "@/db/snapshots";
import { discardDraw, proposeDraw, publishDraw, setDrawPairs, startDrawSwiss } from "@/db/format";
import { reseedBracket, resolveReview, setSeed, unpinTeams } from "@/db/brackets";
import { applyPlan, savePlan } from "@/db/plan";
import { requireAdmin } from "@/lib/session";
import { intOr, str, withFlash } from "@/lib/util";
import type { FormatPlan } from "@/engine/plan";

type Result = { ok: boolean; message: string };

async function divisionOf(tid: number, divisionId: number) {
  const [d] = await db.select().from(divisions).where(and(eq(divisions.id, divisionId), eq(divisions.tournamentId, tid)));
  return d ?? null;
}

export async function savePlanAction(tid: number, divisionId: number, plan: FormatPlan): Promise<Result> {
  await requireAdmin();
  if (!(await divisionOf(tid, divisionId))) return { ok: false, message: "Division not found." };
  await db.transaction((tx) => savePlan(tx, tid, divisionId, plan));
  return { ok: true, message: "Draft saved." };
}

export async function buildPlanAction(tid: number, divisionId: number, plan: FormatPlan): Promise<Result> {
  await requireAdmin();
  try {
    const out = await db.transaction(async (tx) => {
      await clearSnapshots(tx, tid);
      const r = await applyPlan(tx, tid, divisionId, plan);
      await bump(tx, tid);
      return r;
    });
    revalidatePath(`/admin/t/${tid}`, "layout");
    return { ok: true, message: `Built: ${out.stages.join(" → ")}.` };
  } catch (e) {
    if (e instanceof ScheduleError) return { ok: false, message: e.message };
    throw e;
  }
}

// ---------- live Swiss draws ----------

async function run(formData: FormData, fn: (tx: Tx, tid: number) => Promise<string>) {
  await requireAdmin();
  const tid = intOr(formData.get("tid"), 0);
  let msg: string;
  let kind: "ok" | "error" = "ok";
  try {
    msg = await db.transaction(async (tx) => {
      const m = await fn(tx, tid);
      await bump(tx, tid);
      return m;
    });
  } catch (e) {
    if (!(e instanceof ScheduleError)) throw e;
    msg = e.message;
    kind = "error";
  }
  revalidatePath(`/admin/t/${tid}`, "layout");
  // Reopen the stage's live panel the action came from.
  const open = str(formData.get("open"));
  redirect(withFlash(`/admin/t/${tid}/format${open ? `?open=${encodeURIComponent(open)}&tab=live` : ""}`, msg, kind));
}

const stageId = (fd: FormData) => intOr(fd.get("stageId"), 0);

export async function startSwissForm(formData: FormData) {
  await run(formData, async (tx, tid) => `Round 1 scheduled (${await startDrawSwiss(tx, tid, stageId(formData))} matches).`);
}

export async function drawForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const g = formData.get("group");
    const d = await proposeDraw(tx, tid, stageId(formData), {
      groupIndex: g === null || g === "" ? undefined : Number(g),
      force: formData.get("force") === "on",
    });
    const rem = d.groups.reduce((n, x) => n + x.rematches, 0);
    return `Round ${d.round} drawn${rem ? ` — ${rem} rematch${rem > 1 ? "es" : ""} couldn't be avoided` : ""}. Check it, then publish.`;
  });
}

export async function setPairsForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const group = intOr(formData.get("group"), 0);
    const count = intOr(formData.get("pairs"), 0);
    const pairs: [number, number][] = [];
    for (let i = 0; i < count; i++) pairs.push([intOr(formData.get(`a${i}`), 0), intOr(formData.get(`b${i}`), 0)]);
    const d = await setDrawPairs(tx, tid, stageId(formData), group, pairs);
    return d.groups[group]!.rematches ? "Saved — note this draw has a rematch." : "Draw updated.";
  });
}

export async function publishDrawForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const r = await publishDraw(tx, tid, stageId(formData));
    return `Round ${r.round} published: ${r.matches} matches on the schedule.`;
  });
}

export async function discardDrawForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    await discardDraw(tx, tid, stageId(formData));
    return "Draw discarded.";
  });
}

// ---------- live bracket lines ----------

export async function setLineTeamForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const team = intOr(formData.get("teamId"), 0);
    const seed = intOr(formData.get("seed"), 0);
    await setSeed(tx, tid, stageId(formData), seed, team || null);
    return team ? `Line ${seed} set by hand.` : `Line ${seed} cleared.`;
  });
}

export async function autoLinesForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const reset = formData.get("reset") === "1";
    await reseedBracket(tx, tid, stageId(formData), reset);
    return reset ? "Every line follows its source again." : "Lines updated from current results (hand-set lines kept).";
  });
}

export async function reviewForm(formData: FormData) {
  const session = await requireAdmin();
  await run(formData, async (tx, tid) => {
    const action = str(formData.get("action")) === "accept" ? "accept" : "keep";
    await resolveReview(tx, tid, intOr(formData.get("matchId"), 0), action, session.name);
    return action === "accept" ? "Scores cleared; the bracket filled in the correct teams." : "Kept as played; teams pinned.";
  });
}

export async function unpinForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    await unpinTeams(tx, tid, intOr(formData.get("matchId"), 0));
    return "Teams are automatic again.";
  });
}

"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, asc, eq } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { bump } from "@/db/mutate";
import { ScheduleError } from "@/db/schedule";
import { courts, divisions, formatTemplates, teams } from "@/db/schema";
import { clearSnapshots } from "@/db/snapshots";
import { clearDivisionFormat, discardDraw, proposeDraw, publishDraw, setDrawPairs, startDrawSwiss } from "@/db/format";
import { reseedBracket, resolveReview, setSeed, unpinTeams } from "@/db/brackets";
import { applyPlan, savePlan } from "@/db/plan";
import { requireAdmin } from "@/lib/session";
import { LOCKED_MESSAGE, isLocked } from "@/lib/lock";
import { intOr, str, withFlash } from "@/lib/util";
import { fromTemplate, toTemplate, type FormatPlan } from "@/engine/plan";

type Result = { ok: boolean; message: string };

async function divisionOf(tid: number, divisionId: number) {
  const [d] = await db.select().from(divisions).where(and(eq(divisions.id, divisionId), eq(divisions.tournamentId, tid)));
  return d ?? null;
}

export async function savePlanAction(tid: number, divisionId: number, plan: FormatPlan): Promise<Result> {
  await requireAdmin(tid);
  if (await isLocked(tid)) return { ok: false, message: LOCKED_MESSAGE };
  if (!(await divisionOf(tid, divisionId))) return { ok: false, message: "Division not found." };
  await db.transaction((tx) => savePlan(tx, tid, divisionId, plan));
  return { ok: true, message: "Draft saved." };
}

export async function buildPlanAction(tid: number, divisionId: number, plan: FormatPlan): Promise<Result> {
  await requireAdmin(tid);
  if (await isLocked(tid)) return { ok: false, message: LOCKED_MESSAGE };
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

/**
 * Start the division over: delete every Swiss and bracket stage and every pool match, scores
 * included. The draft plan stays, so it can be rebuilt. Needs the division name typed to confirm.
 */
export async function resetDivisionForm(formData: FormData) {
  const tid = intOr(formData.get("tid"), 0);
  await requireAdmin(tid);
  const div = await divisionOf(tid, intOr(formData.get("div"), 0));
  const path = `/admin/t/${tid}/format`;
  if (!div) redirect(withFlash(path, "Division not found.", "error"));
  if (await isLocked(tid)) redirect(withFlash(path, LOCKED_MESSAGE, "error"));
  if (str(formData.get("confirm")).trim().toLowerCase() !== "reset") redirect(withFlash(path, "Type RESET to confirm. Nothing was deleted.", "error"));
  await db.transaction(async (tx) => {
    await clearSnapshots(tx, tid);
    await clearDivisionFormat(tx, tid, div.id, true);
    await tx.update(divisions).set({ formatBuilt: null }).where(eq(divisions.id, div.id));
    await bump(tx, tid);
  });
  revalidatePath(`/admin/t/${tid}`, "layout");
  redirect(withFlash(path, "Division reset: Swiss, bracket and pool matches deleted. Your draft plan is kept — build it again when ready."));
}

// ---------- templates ----------

const courtOrder = async (tid: number) =>
  (await db.select({ id: courts.id }).from(courts).where(eq(courts.tournamentId, tid)).orderBy(asc(courts.sortOrder), asc(courts.id))).map((c) => c.id);

/** Save the plan as a reusable template (same name replaces it). Teams become their seeds. */
export async function saveTemplateAction(tid: number, divisionId: number, name: string, plan: FormatPlan): Promise<Result> {
  await requireAdmin(tid);
  const clean = name.trim().slice(0, 80);
  if (!clean) return { ok: false, message: "Give the template a name." };
  if (!(await divisionOf(tid, divisionId))) return { ok: false, message: "Division not found." };
  const seeded = new Map((await db.select({ id: teams.id, seed: teams.seed }).from(teams).where(eq(teams.divisionId, divisionId))).map((x) => [x.id, x.seed]));
  const t = toTemplate(plan, (id) => seeded.get(id) ?? null, await courtOrder(tid));
  if (t.unseeded) return { ok: false, message: `${t.unseeded} slot${t.unseeded === 1 ? " names a team" : "s name teams"} without a seed. Use seeds (or give those teams seeds) so the template works next year.` };
  const [old] = await db.select({ id: formatTemplates.id }).from(formatTemplates).where(eq(formatTemplates.name, clean));
  if (old) await db.update(formatTemplates).set({ plan: t.plan, courtIds: t.courtIds, createdAt: new Date() }).where(eq(formatTemplates.id, old.id));
  else await db.insert(formatTemplates).values({ name: clean, plan: t.plan, courtIds: t.courtIds });
  revalidatePath(`/admin/t/${tid}/format`);
  return { ok: true, message: old ? `Template “${clean}” updated.` : `Saved as template “${clean}”.` };
}

/** A template's plan with its courts mapped onto this tournament's courts, by position. */
export async function loadTemplateAction(tid: number, templateId: number): Promise<Result & { plan?: FormatPlan }> {
  await requireAdmin(tid);
  const [tpl] = await db.select().from(formatTemplates).where(eq(formatTemplates.id, templateId));
  if (!tpl) return { ok: false, message: "Template not found." };
  const mine = await courtOrder(tid);
  const lost = Math.max(0, tpl.courtIds.length - mine.length);
  return {
    ok: true,
    plan: fromTemplate(tpl.plan, tpl.courtIds, mine),
    message: `Loaded “${tpl.name}”. Review it, then save or build.${lost ? ` This tournament has ${lost} fewer court${lost === 1 ? "" : "s"}; check court picks.` : ""}`,
  };
}

export async function deleteTemplateAction(tid: number, templateId: number): Promise<Result> {
  await requireAdmin(tid);
  await db.delete(formatTemplates).where(eq(formatTemplates.id, templateId));
  revalidatePath(`/admin/t/${tid}/format`);
  return { ok: true, message: "Template deleted." };
}

// ---------- live Swiss draws ----------

async function run(formData: FormData, fn: (tx: Tx, tid: number) => Promise<string>) {
  const tid = intOr(formData.get("tid"), 0);
  await requireAdmin(tid);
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
  const session = await requireAdmin(intOr(formData.get("tid"), 0));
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

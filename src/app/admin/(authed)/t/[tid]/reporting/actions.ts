"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { tournaments } from "@/db/schema";
import { ScheduleError } from "@/db/schedule";
import { decideReport, ensureReportTokens, regenerateReportTokens } from "@/db/reports";
import type { ReportingMode, ReportingSettings } from "@/engine/types";
import { passwordProblem } from "@/lib/password";
import { open, seal } from "@/lib/secretBox";
import { requireAdmin } from "@/lib/session";
import { intOr, withFlash } from "@/lib/util";

/** Settings → Score reporting: the mode and its approval / password toggles. */
export async function updateReporting(formData: FormData) {
  const tid = intOr(formData.get("tid"), 0);
  await requireAdmin(tid);
  const back = `/admin/t/${tid}#reporting`;
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, tid));
  if (!t) redirect("/admin");
  const m = String(formData.get("mode") ?? "");
  const mode: ReportingMode = m === "password" || m === "links" ? m : "scorers";
  const next: ReportingSettings = {
    mode,
    scorerApproval: formData.get("scorerApproval") === "on",
    passwordApproval: formData.get("passwordApproval") === "on",
    linkApproval: formData.get("linkApproval") === "on",
    linkPassword: formData.get("linkPassword") === "on",
  };
  if (mode === "password" && !t.reportPasswordSealed && !t.reportPasswordHash) redirect(withFlash(back, "Set a scoring password first (Change).", "error"));
  if (mode === "links" && next.linkPassword && !t.qrPasswordSealed) redirect(withFlash(back, "Set the QR password first (Change).", "error"));
  await db.transaction(async (tx) => {
    await tx.update(tournaments).set({ settings: { ...t.settings, reporting: next } }).where(eq(tournaments.id, tid));
    if (mode === "links") await ensureReportTokens(tx as unknown as Tx, tid);
  });
  revalidatePath(`/admin/t/${tid}`, "layout");
  redirect(withFlash(back, "Score reporting saved."));
}

type Which = "scoring" | "qr";

/** Set the scoring password (signs out everyone using the old one) or the QR password. */
export async function setReportingPassword(tid: number, which: Which, password: string): Promise<{ ok: boolean; message: string }> {
  await requireAdmin(tid);
  const problem = passwordProblem(password);
  if (problem) return { ok: false, message: problem };
  await db
    .update(tournaments)
    .set(
      which === "scoring"
        ? { reportPasswordSealed: seal(password), reportPasswordHash: null, reportPasswordVersion: sql`${tournaments.reportPasswordVersion} + 1` }
        : { qrPasswordSealed: seal(password) },
    )
    .where(eq(tournaments.id, tid));
  revalidatePath(`/admin/t/${tid}`);
  return { ok: true, message: which === "scoring" ? "Scoring password changed. Anyone signed in with the old one is signed out." : "QR password changed." };
}

/** Show a password to an admin of the tournament. */
export async function revealReportingPassword(tid: number, which: Which): Promise<{ ok: boolean; password: string | null; message?: string }> {
  await requireAdmin(tid);
  const [t] = await db.select({ a: tournaments.reportPasswordSealed, b: tournaments.qrPasswordSealed, legacy: tournaments.reportPasswordHash }).from(tournaments).where(eq(tournaments.id, tid));
  const sealed = which === "scoring" ? t?.a : t?.b;
  const plain = open(sealed);
  if (plain !== null) return { ok: true, password: plain };
  if (which === "scoring" && t?.legacy) return { ok: false, password: null, message: "This password was set before it could be shown. Change it to see it." };
  return { ok: false, password: null, message: "No password set yet." };
}

/** Replace every match's report link (old links and printed QR codes stop working). */
export async function regenerateLinks(formData: FormData) {
  const tid = intOr(formData.get("tid"), 0);
  await requireAdmin(tid);
  await db.transaction((tx) => regenerateReportTokens(tx as unknown as Tx, tid));
  redirect(withFlash(`/admin/t/${tid}/scores/links`, "New links made. The old ones no longer work."));
}

/** Approve or reject a reported score. */
export async function decideReportAction(tid: number, reportId: number, approve: boolean): Promise<{ ok: boolean; message: string }> {
  const me = await requireAdmin(tid);
  try {
    const message = await db.transaction((tx) => decideReport(tx as unknown as Tx, tid, reportId, approve, me.name));
    revalidatePath(`/admin/t/${tid}`, "layout");
    return { ok: true, message };
  } catch (e) {
    if (e instanceof ScheduleError) return { ok: false, message: e.message };
    throw e;
  }
}

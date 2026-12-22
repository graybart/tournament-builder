"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { tournaments } from "@/db/schema";
import { ScheduleError } from "@/db/schedule";
import { decideReport, ensureReportTokens, regenerateReportTokens } from "@/db/reports";
import type { ReportingSettings } from "@/engine/types";
import { hashPassword, passwordProblem } from "@/lib/password";
import { requireAdmin } from "@/lib/session";
import { intOr, rawStr, withFlash } from "@/lib/util";

/** Settings → Score reporting. */
export async function updateReporting(formData: FormData) {
  const tid = intOr(formData.get("tid"), 0);
  await requireAdmin(tid);
  const back = `/admin/t/${tid}#reporting`;
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, tid));
  if (!t) redirect("/admin");
  const next: ReportingSettings = {
    scorers: formData.get("scorers") === "on",
    password: formData.get("password") === "on",
    links: formData.get("links") === "on",
    approval: formData.get("approval") === "on",
  };
  const newPassword = rawStr(formData.get("newPassword"));
  if (newPassword) {
    const problem = passwordProblem(newPassword);
    if (problem) redirect(withFlash(back, `Reporting password: ${problem}`, "error"));
  }
  if (next.password && !newPassword && !t.reportPasswordHash) redirect(withFlash(back, "Set a reporting password to let people report with one.", "error"));
  await db.transaction(async (tx) => {
    await tx
      .update(tournaments)
      .set({
        settings: { ...t.settings, reporting: next },
        // A new password signs out everyone who used the old one.
        ...(newPassword ? { reportPasswordHash: await hashPassword(newPassword), reportPasswordVersion: sql`${tournaments.reportPasswordVersion} + 1` } : {}),
      })
      .where(eq(tournaments.id, tid));
    if (next.links) await ensureReportTokens(tx as unknown as Tx, tid);
  });
  revalidatePath(`/admin/t/${tid}`, "layout");
  redirect(withFlash(back, newPassword ? "Score reporting saved. The new password is in effect; anyone using the old one is signed out." : "Score reporting saved."));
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

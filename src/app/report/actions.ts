"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { tournaments } from "@/db/schema";
import { ScheduleError } from "@/db/schedule";
import { matchByToken, submitReport, type ReportOutcome } from "@/db/reports";
import { REPORT_COOKIE, SESSION_TTL_SECONDS, signReporter } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { reportingOf } from "@/lib/reporting";
import { matchesSealed } from "@/lib/secretBox";
import { currentReporter } from "@/lib/reporter";
import { rawStr, str, withFlash } from "@/lib/util";
import type { SetScore } from "@/engine/types";

async function tournamentBySlug(slug: string) {
  const [t] = await db.select().from(tournaments).where(eq(tournaments.slug, slug));
  return t ?? null;
}

/** Sign in with the event's reporting password and your name. */
export async function reporterSignIn(formData: FormData) {
  const slug = str(formData.get("slug"));
  const back = `/report/${slug}`;
  const t = await tournamentBySlug(slug);
  if (!t || reportingOf(t.settings.reporting).mode !== "password" || !(t.reportPasswordSealed || t.reportPasswordHash))
    redirect(withFlash(back, "Score reporting with a password is off for this event.", "error"));
  const name = str(formData.get("name")).slice(0, 60);
  if (name.length < 2) redirect(withFlash(back, "Enter your name.", "error"));
  const typed = rawStr(formData.get("password"));
  // Passwords set before they could be shown were stored as a hash.
  const ok = t.reportPasswordSealed ? matchesSealed(typed, t.reportPasswordSealed) : await verifyPassword(typed, t.reportPasswordHash);
  if (!ok) {
    await new Promise((r) => setTimeout(r, 400));
    redirect(withFlash(back, "That isn’t the scoring password.", "error"));
  }
  (await cookies()).set(REPORT_COOKIE, await signReporter(t.id, name, t.reportPasswordVersion), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  redirect(back);
}

export async function reporterSignOut(formData: FormData) {
  (await cookies()).delete(REPORT_COOKIE);
  redirect(`/report/${str(formData.get("slug"))}`);
}

export type SubmitResult = { ok: true; outcome: ReportOutcome } | { ok: false; message: string };

function cleanSets(sets: SetScore[]): SetScore[] {
  return (Array.isArray(sets) ? sets : []).slice(0, 7).map((s) => ({ a: Math.max(0, Math.trunc(Number(s?.a) || 0)), b: Math.max(0, Math.trunc(Number(s?.b) || 0)) }));
}

async function run(tid: number, fn: (tx: Tx) => Promise<ReportOutcome>): Promise<SubmitResult> {
  try {
    // No revalidatePath: it would refresh the reporter's page and swap the "Sent" message for
    // "already final". Admin and public pages load fresh data on their own.
    void tid;
    const outcome = await db.transaction((tx) => fn(tx as unknown as Tx));
    return { ok: true, outcome };
  } catch (e) {
    if (e instanceof ScheduleError) return { ok: false, message: e.message };
    throw e;
  }
}

/** A final score from the report page (scorer, password reporter, or admin). */
export async function submitScoreAction(slug: string, matchId: number, sets: SetScore[]): Promise<SubmitResult> {
  const t = await tournamentBySlug(slug);
  if (!t) return { ok: false, message: "Tournament not found." };
  const who = await currentReporter(t);
  if (!who) return { ok: false, message: "You’re signed out. Sign in again to report scores." };
  return run(t.id, (tx) => submitReport(tx, t.id, { matchId: Math.trunc(Number(matchId)) || 0, sets: cleanSets(sets), reporter: who.name, via: who.via, accountId: who.accountId }));
}

/**
 * A final score from a match's own link (QR code on the score sheet). The link is the permission,
 * plus the QR password when the tournament asks for one.
 */
export async function submitLinkScoreAction(token: string, name: string, sets: SetScore[], password = ""): Promise<SubmitResult> {
  const hit = await db.transaction((tx) => matchByToken(tx as unknown as Tx, token));
  if (!hit) return { ok: false, message: "This link doesn’t work anymore. Ask the scorer’s table." };
  const who = name.trim().slice(0, 60);
  if (who.length < 2) return { ok: false, message: "Enter your name." };
  if (hit.passwordRequired && !matchesSealed(password, hit.qrPasswordSealed)) {
    await new Promise((r) => setTimeout(r, 400));
    return { ok: false, message: "That isn’t the password." };
  }
  return run(hit.tournamentId, (tx) => submitReport(tx, hit.tournamentId, { matchId: hit.matchId, sets: cleanSets(sets), reporter: who, via: "link" }));
}

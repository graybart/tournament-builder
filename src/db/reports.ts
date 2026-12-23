import "server-only";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Tx } from "./client";
import { divisions, matches, scoreReports, stages, teams, tournaments } from "./schema";
import { saveScore } from "./scores";
import { bump } from "./mutate";
import { ScheduleError } from "./schedule";
import { validateSets } from "@/engine/score";
import type { ReportingSettings, SetScore } from "@/engine/types";
import { randomToken } from "@/lib/password";
import { reportingOf } from "@/lib/reporting";

export type ReportVia = "scorer" | "password" | "link";
const VIA_LABEL: Record<ReportVia, string> = { scorer: "scorer", password: "reporting password", link: "match link" };

/** Does a score from this kind of reporter wait for an admin? Admins' scores never do. */
export function needsApproval(r: ReportingSettings | undefined, via: ReportVia | "admin"): boolean {
  const x = reportingOf(r);
  return via === "scorer" ? x.scorerApproval : via === "password" ? x.passwordApproval : via === "link" ? x.linkApproval : false;
}

export interface ReportInput {
  matchId: number;
  sets: SetScore[];
  /** Name the reporter gave, or their account's name. */
  reporter: string;
  via: ReportVia | "admin";
  accountId?: number | null;
}

export type ReportOutcome = { status: "applied" | "pending"; number: number };

/**
 * A final score from a reporter. Admins' scores count right away; others' count right away or
 * wait for an admin, by the tournament's setting. A match that's already final can only be
 * changed by an admin (on the Scores tab).
 */
export async function submitReport(tx: Tx, tournamentId: number, input: ReportInput): Promise<ReportOutcome> {
  const [row] = await tx
    .select({ m: matches, format: stages.matchFormat, settings: tournaments.settings })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .innerJoin(tournaments, eq(tournaments.id, divisions.tournamentId))
    .where(and(eq(matches.id, input.matchId), eq(divisions.tournamentId, tournamentId)));
  if (!row) throw new ScheduleError("Match not found.");
  const { m } = row;
  if (!m.teamAId || !m.teamBId) throw new ScheduleError(`Both teams for M${m.number} aren’t set yet.`);
  if (m.status === "final" && input.via !== "admin") throw new ScheduleError(`M${m.number} is already final. Ask an admin to correct it.`);
  const sets = input.sets.filter((s) => !(s.a === 0 && s.b === 0));
  if (!sets.length) throw new ScheduleError("Enter the score of each set played.");
  const { errors } = validateSets(sets, m.matchFormat ?? row.format);
  if (errors.length) throw new ScheduleError(errors.join(" "));

  const reporter = input.reporter.trim().slice(0, 60) || "Unknown";
  const approval = needsApproval(row.settings.reporting, input.via);
  if (approval) {
    // A newer report replaces the same person's earlier one still waiting.
    await tx
      .update(scoreReports)
      .set({ status: "rejected", decidedBy: "Replaced by a newer report", decidedAt: new Date() })
      .where(and(eq(scoreReports.matchId, m.id), eq(scoreReports.status, "pending"), eq(scoreReports.reporter, reporter)));
    // Nothing public changes until an admin approves it; the admin bell picks it up.
    await tx.insert(scoreReports).values({ tournamentId, matchId: m.id, sets, reporter, via: input.via as ReportVia, accountId: input.accountId ?? null });
    return { status: "pending", number: m.number };
  }
  const actor = input.via === "admin" ? reporter : `${reporter} (${VIA_LABEL[input.via]})`;
  await saveScore(tx, tournamentId, { matchId: m.id, sets, status: "final", expectedVersion: m.version, actor });
  if (input.via !== "admin")
    await tx.insert(scoreReports).values({ tournamentId, matchId: m.id, sets, reporter, via: input.via, accountId: input.accountId ?? null, status: "applied", decidedAt: new Date() });
  await bump(tx, tournamentId);
  return { status: "applied", number: m.number };
}

/** Reported scores waiting for an admin, oldest first. */
export async function pendingReports(tx: Tx, tournamentId: number) {
  const rows = await tx
    .select({ r: scoreReports, number: matches.number, a: matches.teamAId, b: matches.teamBId, status: matches.status, sets: matches.sets })
    .from(scoreReports)
    .innerJoin(matches, eq(matches.id, scoreReports.matchId))
    .where(and(eq(scoreReports.tournamentId, tournamentId), eq(scoreReports.status, "pending")))
    .orderBy(asc(scoreReports.at));
  const ids = [...new Set(rows.flatMap((x) => [x.a, x.b]).filter((x): x is number => !!x))];
  const names = ids.length ? new Map((await tx.select({ id: teams.id, name: teams.name }).from(teams).where(inArray(teams.id, ids))).map((t) => [t.id, t.name])) : new Map<number, string>();
  return rows.map((x) => ({
    id: x.r.id,
    matchId: x.r.matchId,
    number: x.number,
    teamA: x.a ? (names.get(x.a) ?? "?") : "?",
    teamB: x.b ? (names.get(x.b) ?? "?") : "?",
    sets: x.r.sets,
    reporter: x.r.reporter,
    via: x.r.via,
    at: x.r.at,
    /** The match already has a final score (someone else's report or an admin's entry). */
    matchFinal: x.status === "final",
    matchSets: x.sets,
  }));
}
export type PendingReport = Awaited<ReturnType<typeof pendingReports>>[number];

/** Approve (the score becomes the match's final score) or reject a waiting report. */
export async function decideReport(tx: Tx, tournamentId: number, reportId: number, approve: boolean, admin: string): Promise<string> {
  const [r] = await tx
    .select()
    .from(scoreReports)
    .where(and(eq(scoreReports.id, reportId), eq(scoreReports.tournamentId, tournamentId)));
  if (!r) throw new ScheduleError("Report not found.");
  if (r.status !== "pending") throw new ScheduleError("That report was already handled.");
  const [m] = await tx.select({ number: matches.number, version: matches.version }).from(matches).where(eq(matches.id, r.matchId));
  if (approve) {
    await saveScore(tx, tournamentId, {
      matchId: r.matchId,
      sets: r.sets,
      status: "final",
      expectedVersion: m!.version,
      actor: `${admin} (approved ${r.reporter}’s report)`,
    });
    // Other reports for the match are settled by this one.
    await tx
      .update(scoreReports)
      .set({ status: "rejected", decidedBy: `${admin} (approved another report)`, decidedAt: new Date() })
      .where(and(eq(scoreReports.matchId, r.matchId), eq(scoreReports.status, "pending")));
  }
  await tx
    .update(scoreReports)
    .set({ status: approve ? "applied" : "rejected", decidedBy: admin, decidedAt: new Date() })
    .where(eq(scoreReports.id, r.id));
  if (approve) await bump(tx, tournamentId);
  return approve ? `M${m!.number} is final.` : `Rejected ${r.reporter}’s report for M${m!.number}.`;
}

/** Reports for one match, newest first (shown in the admin score dialog and edit log). */
export async function reportsForMatch(tx: Tx, matchId: number) {
  return tx.select().from(scoreReports).where(eq(scoreReports.matchId, matchId)).orderBy(desc(scoreReports.at));
}

// ---------- per-match links ----------

/** Give every match of the tournament a report link (matches added later get one too). */
export async function ensureReportTokens(tx: Tx, tournamentId: number) {
  const missing = await tx
    .select({ id: matches.id })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(and(eq(divisions.tournamentId, tournamentId), isNull(matches.reportToken)));
  for (const m of missing) await tx.update(matches).set({ reportToken: randomToken() }).where(eq(matches.id, m.id));
  return missing.length;
}

/** New links for every match; old links (and printed QR codes) stop working. */
export async function regenerateReportTokens(tx: Tx, tournamentId: number) {
  const all = await tx
    .select({ id: matches.id })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(eq(divisions.tournamentId, tournamentId));
  for (const m of all) await tx.update(matches).set({ reportToken: randomToken() }).where(eq(matches.id, m.id));
}

/** The match a report link points to, with its tournament, while links are on. */
export async function matchByToken(tx: Tx, token: string) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(token)) return null;
  const [row] = await tx
    .select({ matchId: matches.id, tournamentId: divisions.tournamentId, settings: tournaments.settings, qrPasswordSealed: tournaments.qrPasswordSealed })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .innerJoin(tournaments, eq(tournaments.id, divisions.tournamentId))
    .where(eq(matches.reportToken, token));
  const r = reportingOf(row?.settings.reporting);
  if (!row || r.mode !== "links") return null;
  return { matchId: row.matchId, tournamentId: row.tournamentId, passwordRequired: r.linkPassword, approval: r.linkApproval, qrPasswordSealed: row.qrPasswordSealed };
}

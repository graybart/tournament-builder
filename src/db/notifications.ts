// Admin notifications: everything in a tournament that needs the director's attention.
// Some are stored (scoreboard problems raised as scores arrive, see db/hub.ts); the rest are
// worked out on each read from the schedule and the clock. Takes a transaction (tests use it).
import { and, asc, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { Tx } from "./client";
import { courtAlerts, courtBoards, courts, divisions, matches, scoreReports, stages } from "./schema";
import { getSiteSettings } from "./site";
import type { SwissStageConfig } from "@/engine/types";

export interface AlertView {
  /** Stable id of the condition; used to dismiss it. */
  key: string;
  kind: string;
  courtId: number | null;
  matchId: number | null;
  message: string;
  createdAt: string;
  /** Where to go to deal with it. */
  href: string;
  /** "problem" (amber) or "todo" (a normal step, e.g. confirm a result or draw a round). */
  tone: "problem" | "todo";
}

/** A court with a live match that hasn't been heard from for this long. */
export const SILENT_MS = 60_000;
/** A live match this far past its expected end. */
export const OVERDUE_MS = 10 * 60_000;
/** A court idle this long between matches. */
export const IDLE_MS = 10 * 60_000;
/** Only look at matches from the last half day (so old test data doesn't nag). */
const RECENT_MS = 12 * 3600_000;

const TODO = new Set(["confirm", "swiss_ready", "swiss_draft", "report"]);

const ago = (now: Date, at: Date) => `${Math.max(1, Math.round((now.getTime() - at.getTime()) / 60_000))} min`;

/**
 * Open notifications for a tournament, problems first, newest first:
 * - scoreboard problems (stored; see db/hub.ts)
 * - a court's scoreboard silent while its match is live
 * - Swiss rounds ready to draw, or drawn but not published
 * - a live match well past its expected end (report the score or check the court)
 * - a court idle too long before its next match
 */
export async function listNotifications(tx: Tx, tournamentId: number, now = new Date()): Promise<AlertView[]> {
  const base = `/admin/t/${tournamentId}`;
  const out: AlertView[] = [];
  const stored = await tx
    .select()
    .from(courtAlerts)
    .where(and(eq(courtAlerts.tournamentId, tournamentId), isNull(courtAlerts.resolvedAt), isNull(courtAlerts.dismissedAt)))
    .orderBy(sql`${courtAlerts.createdAt} desc`);
  for (const r of stored)
    out.push({
      key: r.key,
      kind: r.kind,
      courtId: r.courtId,
      matchId: r.matchId,
      message: r.message,
      createdAt: r.createdAt.toISOString(),
      href: `${base}/advanced/hub#court-${r.courtId ?? ""}`,
      tone: TODO.has(r.kind) ? "todo" : "problem",
    });

  // Worked out now. Dismissed ones are remembered as stored rows with dismissedAt set.
  const dismissed = new Set(
    (
      await tx
        .select({ key: courtAlerts.key })
        .from(courtAlerts)
        .where(and(eq(courtAlerts.tournamentId, tournamentId), isNotNull(courtAlerts.dismissedAt)))
    ).map((r) => r.key),
  );
  const add = (a: Omit<AlertView, "tone">) => {
    if (!dismissed.has(a.key)) out.push({ ...a, tone: TODO.has(a.kind) ? "todo" : "problem" });
  };

  const courtRows = await tx.select().from(courts).where(eq(courts.tournamentId, tournamentId)).orderBy(asc(courts.sortOrder));
  const courtName = new Map(courtRows.map((c) => [c.id, c.name]));
  const stageRows = await tx
    .select({ s: stages })
    .from(stages)
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(eq(divisions.tournamentId, tournamentId));
  const stageIds = stageRows.map((r) => r.s.id);
  const ms = stageIds.length ? await tx.select().from(matches).where(inArray(matches.stageId, stageIds)).orderBy(asc(matches.queueOrder), asc(matches.number)) : [];

  // Scoreboard gone quiet during a live match.
  const quiet = await tx
    .select({ courtId: courtBoards.courtId, at: courtBoards.receivedAt, matchId: courtBoards.matchId })
    .from(courtBoards)
    .innerJoin(matches, eq(matches.id, courtBoards.matchId))
    .where(and(eq(courtBoards.tournamentId, tournamentId), eq(matches.status, "live"), lt(courtBoards.receivedAt, new Date(now.getTime() - SILENT_MS))));
  for (const q of quiet) {
    const m = ms.find((x) => x.id === q.matchId);
    add({
      key: `silent:c${q.courtId}:${Math.floor(q.at.getTime() / 60_000)}`,
      kind: "silent",
      courtId: q.courtId,
      matchId: q.matchId,
      message: `${courtName.get(q.courtId) ?? "A court"}: no scoreboard data for ${ago(now, q.at)} while M${m?.number ?? "?"} is live. Check the court unit and the hub.`,
      createdAt: q.at.toISOString(),
      href: `${base}/advanced/hub#court-${q.courtId}`,
    });
  }

  // Swiss rounds to draw or publish.
  for (const { s } of stageRows) {
    if (s.type !== "swiss") continue;
    const cfg = s.config as SwissStageConfig;
    const sm = ms.filter((m) => m.stageId === s.id);
    const last = Math.max(0, ...sm.map((m) => m.round));
    const href = `${base}/format?open=${encodeURIComponent(cfg.planBlock ?? "")}&tab=live`;
    if (cfg.pendingDraw)
      add({ key: `swiss_draft:s${s.id}:r${cfg.pendingDraw.round}`, kind: "swiss_draft", courtId: null, matchId: null, message: `${s.name}: the round ${cfg.pendingDraw.round} draw is waiting to be published.`, createdAt: now.toISOString(), href });
    else if (last > 0 && last < cfg.rounds && sm.length && sm.every((m) => m.status === "final")) {
      const lastFinal = sm.reduce((t, m) => Math.max(t, m.finalizedAt?.getTime() ?? 0), 0);
      add({ key: `swiss_ready:s${s.id}:r${last + 1}`, kind: "swiss_ready", courtId: null, matchId: null, message: `${s.name}: round ${last} is done. Round ${last + 1} is ready to draw.`, createdAt: new Date(lastFinal || now.getTime()).toISOString(), href });
    }
  }

  // Scores reported by scorers, the reporting password or match links, waiting for approval.
  const reports = await tx
    .select({ id: scoreReports.id, reporter: scoreReports.reporter, sets: scoreReports.sets, at: scoreReports.at, number: matches.number, matchId: matches.id })
    .from(scoreReports)
    .innerJoin(matches, eq(matches.id, scoreReports.matchId))
    .where(and(eq(scoreReports.tournamentId, tournamentId), eq(scoreReports.status, "pending")))
    .orderBy(asc(scoreReports.at));
  for (const r of reports)
    out.push({
      key: `report:${r.id}`,
      kind: "report",
      courtId: null,
      matchId: r.matchId,
      message: `M${r.number}: ${r.reporter} reported ${r.sets.map((x) => `${x.a}-${x.b}`).join(", ")}. Approve or reject it.`,
      createdAt: r.at.toISOString(),
      href: `${base}/scores#reports`,
      tone: "todo",
    });

  const site = await getSiteSettings(tx);
  const recent = (d: Date | null) => !!d && now.getTime() - d.getTime() < RECENT_MS;
  for (const c of courtRows) {
    const onCourt = ms.filter((m) => m.courtId === c.id);
    // A live match well past when it should have ended.
    for (const m of onCourt) {
      if (m.status !== "live" || !m.actualStart || !recent(m.actualStart)) continue;
      const end = m.actualStart.getTime() + (m.minutes ?? site.defaultMatchMinutes) * 60_000;
      if (now.getTime() - end < OVERDUE_MS) continue;
      add({
        key: `overdue:m${m.id}`,
        kind: "overdue",
        courtId: c.id,
        matchId: m.id,
        message: `${c.name}: M${m.number} should have ended about ${ago(now, new Date(end))} ago. Report its score, or check that the court is on time.`,
        createdAt: new Date(end + OVERDUE_MS).toISOString(),
        href: `${base}/scores`,
      });
    }
    // Court idle: its last match finished a while ago and the next one (teams known, allowed to start) hasn't begun.
    if (onCourt.some((m) => m.status === "live")) continue;
    const lastDone = onCourt.filter((m) => m.status === "final" && m.finalizedAt).sort((a, b) => b.finalizedAt!.getTime() - a.finalizedAt!.getTime())[0];
    if (!lastDone || !recent(lastDone.finalizedAt)) continue;
    const next = onCourt.find((m) => m.status === "scheduled" && m.teamAId && m.teamBId);
    if (!next) continue;
    const readyAt = Math.max(lastDone.finalizedAt!.getTime(), next.notBefore?.getTime() ?? 0);
    if (now.getTime() - readyAt < IDLE_MS) continue;
    add({
      key: `idle:c${c.id}:m${next.id}`,
      kind: "idle",
      courtId: c.id,
      matchId: next.id,
      message: `${c.name} has been idle for ${ago(now, new Date(readyAt))}: M${next.number} hasn't started since M${lastDone.number} finished.`,
      createdAt: new Date(readyAt + IDLE_MS).toISOString(),
      href: `${base}/scores`,
    });
  }

  return out.sort((a, b) => (a.tone === b.tone ? b.createdAt.localeCompare(a.createdAt) : a.tone === "problem" ? -1 : 1));
}

/** Hide a notification. A stored one is marked dismissed; a worked-out one is remembered by key. */
export async function dismissNotification(tx: Tx, tournamentId: number, key: string) {
  const k = key.slice(0, 200);
  await tx
    .insert(courtAlerts)
    .values({ tournamentId, key: k, kind: k.split(":")[0] ?? "other", message: "", dismissedAt: new Date() })
    .onConflictDoUpdate({ target: [courtAlerts.tournamentId, courtAlerts.key], set: { dismissedAt: new Date() } });
}

import "server-only";
import { and, eq } from "drizzle-orm";
import { db, type Tx } from "./client";
import { divisions, matches, pools, scoreReports, stages, teams, courts } from "./schema";
import { sideLabels } from "./format";

/** What the score-entry page shows for one match of a tournament (null when it isn't one). */
export async function matchForReport(tournamentId: number, matchId: number) {
  const [row] = await db
    .select({ m: matches, stage: stages, pool: pools.name, court: courts.name })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .leftJoin(pools, eq(pools.id, matches.poolId))
    .leftJoin(courts, eq(courts.id, matches.courtId))
    .where(and(eq(matches.id, matchId), eq(divisions.tournamentId, tournamentId)));
  if (!row) return null;
  const { m } = row;
  const ids = [m.teamAId, m.teamBId].filter((x): x is number => !!x);
  const names = new Map((ids.length ? await db.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.tournamentId, tournamentId)) : []).map((t) => [t.id, t.name]));
  const labels = ids.length < 2 ? await db.transaction((tx) => sideLabels(tx as unknown as Tx, tournamentId)) : null;
  const [pending] = await db
    .select({ id: scoreReports.id })
    .from(scoreReports)
    .where(and(eq(scoreReports.matchId, m.id), eq(scoreReports.status, "pending")))
    .limit(1);
  return {
    id: m.id,
    number: m.number,
    status: m.status,
    sets: m.sets,
    ready: !!(m.teamAId && m.teamBId),
    teamA: m.teamAId ? (names.get(m.teamAId) ?? "?") : (labels?.get(m.id)?.a ?? "Not set"),
    teamB: m.teamBId ? (names.get(m.teamBId) ?? "?") : (labels?.get(m.id)?.b ?? "Not set"),
    format: m.matchFormat ?? row.stage.matchFormat,
    where: [row.court, row.pool ?? row.stage.name].filter(Boolean).join(" · "),
    pending: !!pending,
  };
}

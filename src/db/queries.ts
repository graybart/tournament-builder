import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "./client";
import { computedSeeds, stagesOf, swissStandings } from "./brackets";
import { bracketSeeds, courts, divisions, matches, pools, poolTeams, scoreAudit, stages, teams, tournaments } from "./schema";

export async function listTournaments() {
  return db.select().from(tournaments).orderBy(sql`${tournaments.startDate} desc`, asc(tournaments.id));
}

export async function getTournament(id: number) {
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, id));
  return t ?? null;
}

export async function getActiveTournament() {
  const [t] = await db.select().from(tournaments).where(eq(tournaments.isActive, true));
  return t ?? null;
}

/** Everything the admin team/pool screens need for one tournament. */
export async function getTournamentSetup(tournamentId: number) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) return null;

  const [divisionRows, courtRows, teamRows] = await Promise.all([
    db.select().from(divisions).where(eq(divisions.tournamentId, tournamentId)).orderBy(asc(divisions.sortOrder)),
    db.select().from(courts).where(eq(courts.tournamentId, tournamentId)).orderBy(asc(courts.sortOrder), asc(courts.id)),
    db.select().from(teams).where(eq(teams.tournamentId, tournamentId)).orderBy(sql`${teams.seed} asc nulls last`, asc(teams.id)),
  ]);

  const divisionIds = divisionRows.map((d) => d.id);
  const stageRows = divisionIds.length
    ? await db.select().from(stages).where(inArray(stages.divisionId, divisionIds)).orderBy(asc(stages.sortOrder))
    : [];
  const poolStage = stageRows.find((s) => s.type === "pool") ?? null;

  const poolRows = poolStage
    ? await db.select().from(pools).where(eq(pools.stageId, poolStage.id)).orderBy(asc(pools.sortOrder), asc(pools.id))
    : [];
  const membership = poolRows.length
    ? await db
        .select()
        .from(poolTeams)
        .where(inArray(poolTeams.poolId, poolRows.map((p) => p.id)))
        .orderBy(asc(poolTeams.position))
    : [];
  const poolMatchCount = poolStage
    ? (await db.select({ n: sql<number>`count(*)::int` }).from(matches).where(eq(matches.stageId, poolStage.id)))[0]!.n
    : 0;

  const teamById = new Map(teamRows.map((t) => [t.id, t]));
  const poolOfTeam = new Map(membership.map((m) => [m.teamId, m.poolId]));
  const poolsWithTeams = poolRows.map((p) => ({
    ...p,
    teams: membership.filter((m) => m.poolId === p.id).map((m) => teamById.get(m.teamId)!).filter(Boolean),
  }));

  return {
    tournament,
    division: divisionRows[0] ?? null,
    divisions: divisionRows,
    courts: courtRows,
    teams: teamRows.map((t) => ({ ...t, poolId: poolOfTeam.get(t.id) ?? null })),
    stages: stageRows,
    poolStage,
    pools: poolsWithTeams,
    unassigned: teamRows.filter((t) => !poolOfTeam.has(t.id)),
    poolMatchCount,
  };
}

export type TournamentSetup = NonNullable<Awaited<ReturnType<typeof getTournamentSetup>>>;

export async function teamPoolInStage(teamId: number, stageId: number) {
  const [row] = await db
    .select({ poolId: poolTeams.poolId })
    .from(poolTeams)
    .innerJoin(pools, eq(pools.id, poolTeams.poolId))
    .where(and(eq(poolTeams.teamId, teamId), eq(pools.stageId, stageId)));
  return row?.poolId ?? null;
}

/** Everything the schedule editor needs. */
export async function getScheduleView(tournamentId: number) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) return null;
  const divisionIds = (await db.select({ id: divisions.id }).from(divisions).where(eq(divisions.tournamentId, tournamentId))).map(
    (d) => d.id,
  );
  const [courtRows, teamRows, stageRows] = await Promise.all([
    db.select().from(courts).where(eq(courts.tournamentId, tournamentId)).orderBy(asc(courts.sortOrder), asc(courts.id)),
    db.select().from(teams).where(eq(teams.tournamentId, tournamentId)).orderBy(asc(teams.name)),
    divisionIds.length
      ? db.select().from(stages).where(inArray(stages.divisionId, divisionIds)).orderBy(asc(stages.sortOrder))
      : Promise.resolve([] as (typeof stages.$inferSelect)[]),
  ]);
  const stageIds = stageRows.map((s) => s.id);
  const [poolRows, matchRows] = stageIds.length
    ? await Promise.all([
        db.select().from(pools).where(inArray(pools.stageId, stageIds)).orderBy(asc(pools.sortOrder), asc(pools.id)),
        db.select().from(matches).where(inArray(matches.stageId, stageIds)).orderBy(asc(matches.queueOrder), asc(matches.number)),
      ])
    : [[], []];
  return { tournament, courts: courtRows, teams: teamRows, stages: stageRows, pools: poolRows, matches: matchRows };
}

export type ScheduleView = NonNullable<Awaited<ReturnType<typeof getScheduleView>>>;

/** Pool stage + pools + membership + matches, for standings. */
export async function getPoolStageData(tournamentId: number) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) return null;
  const [row] = await db
    .select({ stage: stages })
    .from(stages)
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(and(eq(divisions.tournamentId, tournamentId), eq(stages.type, "pool")))
    .orderBy(asc(stages.sortOrder))
    .limit(1);
  const stage = row?.stage ?? null;
  const teamRows = await db.select().from(teams).where(eq(teams.tournamentId, tournamentId));
  if (!stage) return { tournament, stage, pools: [], members: [], matches: [], teams: teamRows };
  const poolRows = await db.select().from(pools).where(eq(pools.stageId, stage.id)).orderBy(asc(pools.sortOrder), asc(pools.id));
  const [members, matchRows] = await Promise.all([
    poolRows.length
      ? db.select().from(poolTeams).where(inArray(poolTeams.poolId, poolRows.map((p) => p.id))).orderBy(asc(poolTeams.position))
      : Promise.resolve([] as (typeof poolTeams.$inferSelect)[]),
    db.select().from(matches).where(eq(matches.stageId, stage.id)).orderBy(asc(matches.number)),
  ]);
  return { tournament, stage, pools: poolRows, members, matches: matchRows, teams: teamRows };
}

/** One match with everything the score-entry screen needs. */
export async function getMatchForScoring(tournamentId: number, matchId: number) {
  const [row] = await db
    .select({ m: matches, stage: stages, court: courts, pool: pools })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .leftJoin(courts, eq(courts.id, matches.courtId))
    .leftJoin(pools, eq(pools.id, matches.poolId))
    .where(and(eq(matches.id, matchId), eq(divisions.tournamentId, tournamentId)));
  if (!row) return null;
  const ids = [row.m.teamAId, row.m.teamBId, row.m.workTeamId].filter((x): x is number => x !== null);
  const teamRows = ids.length ? await db.select().from(teams).where(inArray(teams.id, ids)) : [];
  const name = (id: number | null) => (id ? (teamRows.find((t) => t.id === id)?.name ?? "?") : "TBD");
  return { ...row, teamA: name(row.m.teamAId), teamB: name(row.m.teamBId), work: row.m.workTeamId ? name(row.m.workTeamId) : null };
}

export async function getAuditLog(tournamentId: number, matchId?: number) {
  return db
    .select({ a: scoreAudit, number: matches.number, teamAId: matches.teamAId, teamBId: matches.teamBId })
    .from(scoreAudit)
    .innerJoin(matches, eq(matches.id, scoreAudit.matchId))
    .where(and(eq(scoreAudit.tournamentId, tournamentId), matchId ? eq(scoreAudit.matchId, matchId) : undefined))
    .orderBy(sql`${scoreAudit.id} desc`)
    .limit(500);
}

/** Brackets tab: every non-pool stage with its matches, seeds, and what standings say now. */
export async function getBracketsView(tournamentId: number) {
  return db.transaction(async (tx) => {
    const tournament = (await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId)))[0];
    if (!tournament) return null;
    const allStages = await stagesOf(tx, tournamentId);
    const [teamRows, courtRows] = await Promise.all([
      tx.select().from(teams).where(eq(teams.tournamentId, tournamentId)).orderBy(asc(teams.name)),
      tx.select().from(courts).where(eq(courts.tournamentId, tournamentId)).orderBy(asc(courts.sortOrder)),
    ]);
    const poolStage = allStages.find((s) => s.type === "pool") ?? null;
    const poolSizes = poolStage
      ? (
          await tx
            .select({ n: sql<number>`count(${poolTeams.teamId})::int` })
            .from(pools)
            .leftJoin(poolTeams, eq(poolTeams.poolId, pools.id))
            .where(eq(pools.stageId, poolStage.id))
            .groupBy(pools.id)
        ).map((r) => r.n)
      : [];
    const out = [];
    for (const s of allStages.filter((x) => x.type !== "pool")) {
      const [ms, seeds] = await Promise.all([
        tx.select().from(matches).where(eq(matches.stageId, s.id)).orderBy(asc(matches.round), asc(matches.bracketPos)),
        tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, s.id)).orderBy(asc(bracketSeeds.seed)),
      ]);
      const computed = s.type === "bracket" ? await computedSeeds(tx, tournamentId, s) : null;
      const swissRows = s.type === "swiss" ? await swissStandings(tx, tournamentId, s) : null;
      out.push({ stage: s, matches: ms, seeds, computed, swissRows });
    }
    return { tournament, stages: allStages, poolStage, poolSizes, teams: teamRows, courts: courtRows, views: out };
  });
}

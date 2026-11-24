import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, type Tx } from "./client";
import { sideLabels } from "./format";
import { computedSeeds, stagesOf, swissStandings } from "./brackets";
import { bracketSeeds, courts, divisions, matches, pools, poolTeams, scoreAudit, stages, teams, tournaments } from "./schema";

export async function listTournaments() {
  return db.select().from(tournaments).orderBy(sql`${tournaments.startDate} desc`, asc(tournaments.id));
}

export async function getTournament(id: number) {
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, id));
  return t ?? null;
}

/** Tournaments shown on the public home page (several can be live at once). */
export async function getLiveTournaments() {
  return db.select().from(tournaments).where(eq(tournaments.isActive, true)).orderBy(asc(tournaments.startDate), asc(tournaments.name));
}

/**
 * Everything the admin team/pool screens need. Pools and the pool stage are for `divisionId`
 * (default: first division); teams are all teams, each with its division and pool.
 */
export async function getTournamentSetup(tournamentId: number, divisionId?: number | null) {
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
  const division = divisionRows.find((d) => d.id === divisionId) ?? divisionRows[0] ?? null;
  const poolStage = stageRows.find((s) => s.type === "pool" && s.divisionId === division?.id) ?? null;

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
  // Pool of every team in any division (for the Teams tab).
  const allPoolStageIds = stageRows.filter((s) => s.type === "pool").map((s) => s.id);
  const allPools = allPoolStageIds.length
    ? await db.select().from(pools).where(inArray(pools.stageId, allPoolStageIds))
    : [];
  const allMembership = allPools.length
    ? await db.select().from(poolTeams).where(inArray(poolTeams.poolId, allPools.map((p) => p.id)))
    : [];
  const poolNameById = new Map(allPools.map((p) => [p.id, p.name]));
  const anyPoolOfTeam = new Map(allMembership.map((m) => [m.teamId, m.poolId]));
  const scheduledStageIds = allPoolStageIds.length
    ? (
        await db
          .select({ id: matches.stageId })
          .from(matches)
          .where(inArray(matches.stageId, allPoolStageIds))
          .groupBy(matches.stageId)
      ).map((r) => r.id)
    : [];
  const lockedDivisionIds = stageRows.filter((s) => scheduledStageIds.includes(s.id)).map((s) => s.divisionId);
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
    division,
    divisions: divisionRows,
    courts: courtRows,
    teams: teamRows.map((t) => {
      const pid = anyPoolOfTeam.get(t.id) ?? null;
      return { ...t, poolId: pid, poolName: pid ? (poolNameById.get(pid) ?? null) : null };
    }),
    stages: stageRows,
    poolStage,
    pools: poolsWithTeams,
    unassigned: teamRows.filter((t) => t.divisionId === division?.id && !poolOfTeam.has(t.id)),
    poolMatchCount,
    /** Divisions whose pool schedule exists (their pool membership is locked). */
    lockedDivisionIds,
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

/** A division's pool stage + pools + membership + matches, for standings. */
export async function getPoolStageData(tournamentId: number, divisionId?: number | null) {
  const tournament = await getTournament(tournamentId);
  if (!tournament) return null;
  const [row] = await db
    .select({ stage: stages })
    .from(stages)
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(and(eq(divisions.tournamentId, tournamentId), eq(stages.type, "pool"), divisionId ? eq(divisions.id, divisionId) : undefined))
    .orderBy(asc(divisions.sortOrder), asc(stages.sortOrder))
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
  const open = !row.m.teamAId || !row.m.teamBId || !row.m.workTeamId ? (await db.transaction((tx) => sideLabels(tx as unknown as Tx, tournamentId))).get(row.m.id) : undefined;
  const name = (id: number | null, k: "a" | "b") => (id ? (teamRows.find((t) => t.id === id)?.name ?? "?") : (open?.[k] ?? "Not set"));
  const work = row.m.workTeamId ? (teamRows.find((t) => t.id === row.m.workTeamId)?.name ?? "?") : (open?.work ?? null);
  return { ...row, teamA: name(row.m.teamAId, "a"), teamB: name(row.m.teamBId, "b"), work };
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

/** Brackets tab: a division's non-pool stages with matches, seeds, and what standings say now. */
export async function getBracketsView(tournamentId: number, divisionId?: number | null) {
  return db.transaction(async (tx) => {
    const tournament = (await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId)))[0];
    if (!tournament) return null;
    const everyStage = await stagesOf(tx, tournamentId);
    const divId = divisionId ?? everyStage[0]?.divisionId ?? null;
    const allStages = everyStage.filter((s) => s.divisionId === divId);
    const [teamRows, courtRows] = await Promise.all([
      tx.select().from(teams).where(eq(teams.tournamentId, tournamentId)).orderBy(asc(teams.name)),
      tx.select().from(courts).where(eq(courts.tournamentId, tournamentId)).orderBy(asc(courts.sortOrder)),
    ]);
    const poolStage = allStages.find((s) => s.type === "pool") ?? null;
    const poolRows = poolStage
      ? await tx
          .select({ id: pools.id, name: pools.name, n: sql<number>`count(${poolTeams.teamId})::int` })
          .from(pools)
          .leftJoin(poolTeams, eq(poolTeams.poolId, pools.id))
          .where(eq(pools.stageId, poolStage.id))
          .groupBy(pools.id, pools.name, pools.sortOrder)
          .orderBy(asc(pools.sortOrder), asc(pools.id))
      : [];
    const poolSizes = poolRows.map((r) => r.n);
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
    return {
      tournament,
      stages: allStages,
      poolStage,
      poolSizes,
      pools: poolRows.map((p) => ({ id: p.id, name: p.name, size: p.n })),
      teams: teamRows.filter((t) => t.divisionId === divId),
      courts: courtRows,
      views: out,
    };
  });
}

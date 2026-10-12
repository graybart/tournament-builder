import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "./client";
import { courts, divisions, matches, pools, poolTeams, stages, teams, tournaments } from "./schema";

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

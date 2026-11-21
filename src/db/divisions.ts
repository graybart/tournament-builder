// Divisions: create/delete with their pool stage. Takes a transaction; no "server-only" so the
// seed script and the new-tournament wizard can share it.
import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "./client";
import { divisions, matches, pools, stages, teams } from "./schema";
import { ScheduleError } from "./schedule";
import { poolName } from "@/engine/pools";
import { DEFAULT_POOL_FORMAT, defaultTiebreakers, type MatchFormat, type PoolStageConfig } from "@/engine/types";

export interface NewDivision {
  name: string;
  code?: string;
  poolCount: number;
  format?: MatchFormat;
  roundRobin?: "full" | "partial";
  matchesPerTeam?: number;
  courtIds?: number[];
}

/** Create a division with its pool-play stage and `poolCount` empty pools. */
export async function createDivision(tx: Tx, tournamentId: number, input: NewDivision) {
  const name = input.name.trim();
  if (!name) throw new ScheduleError("Division name is required.");
  const [{ n: count } = { n: 0 }] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(divisions)
    .where(eq(divisions.tournamentId, tournamentId));
  const [div] = await tx
    .insert(divisions)
    .values({ tournamentId, name, code: (input.code ?? "").trim(), sortOrder: count, courtIds: input.courtIds ?? [] })
    .returning();
  const format = input.format ?? DEFAULT_POOL_FORMAT;
  const roundRobin = input.roundRobin ?? "full";
  const config: PoolStageConfig = {
    roundRobin,
    ...(roundRobin === "partial" ? { matchesPerTeam: input.matchesPerTeam ?? 3 } : {}),
    tiebreakers: defaultTiebreakers(format),
  };
  const [stage] = await tx
    .insert(stages)
    .values({ divisionId: div!.id, type: "pool", name: "Pool Play", sortOrder: 0, matchFormat: format, config })
    .returning();
  const poolRows = input.poolCount
    ? await tx
        .insert(pools)
        .values(Array.from({ length: input.poolCount }, (_, i) => ({ stageId: stage!.id, name: `Pool ${poolName(i)}`, sortOrder: i })))
        .returning()
    : [];
  return { division: div!, stage: stage!, pools: poolRows };
}

/** Delete a division. Refuses while it has teams or any scheduled matches. */
export async function deleteDivision(tx: Tx, tournamentId: number, divisionId: number) {
  const [div] = await tx
    .select()
    .from(divisions)
    .where(and(eq(divisions.id, divisionId), eq(divisions.tournamentId, tournamentId)));
  if (!div) throw new ScheduleError("Division not found.");
  const [{ n: total } = { n: 0 }] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(divisions)
    .where(eq(divisions.tournamentId, tournamentId));
  if (total <= 1) throw new ScheduleError("A tournament needs at least one division.");
  const [{ n: teamCount } = { n: 0 }] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(teams)
    .where(eq(teams.divisionId, divisionId));
  if (teamCount > 0) throw new ScheduleError(`${div.name} still has ${teamCount} team(s). Move or delete them first.`);
  const [{ n: matchCount } = { n: 0 }] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(matches)
    .innerJoin(stages, eq(stages.id, matches.stageId))
    .where(eq(stages.divisionId, divisionId));
  if (matchCount > 0) throw new ScheduleError(`${div.name} has scheduled matches. Clear its schedule first.`);
  await tx.delete(divisions).where(eq(divisions.id, divisionId));
  return div;
}

/** Find a division by name or code (case-insensitive), for team imports. */
export function matchDivision<T extends { name: string; code: string }>(list: T[], label: string | null): T | undefined {
  if (!label) return undefined;
  const norm = (x: string) => x.toLowerCase().replace(/\s+/g, " ").trim();
  const l = norm(label);
  return list.find((d) => norm(d.name) === l || (d.code && norm(d.code) === l));
}

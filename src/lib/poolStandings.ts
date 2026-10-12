// Compose engine standings for every pool in a stage. Pure — callers pass rows they've loaded.
import { applyOverride, computeStandings, type StandingRow } from "@/engine/standings";
import { defaultTiebreakers, type MatchFormat, type PoolStageConfig, type SetScore } from "@/engine/types";

export interface PoolInfo {
  id: number;
  name: string;
  rankOverride: number[] | null;
}

export interface MatchInfo {
  poolId: number | null;
  teamAId: number | null;
  teamBId: number | null;
  sets: SetScore[];
  status: "scheduled" | "live" | "final";
}

export interface PoolStandings {
  pool: PoolInfo;
  rows: StandingRow[];
  /** Final matches / total matches in the pool. */
  completed: number;
  total: number;
  overridden: boolean;
}

export function poolStandings(
  stage: { matchFormat: MatchFormat; config: unknown },
  poolList: PoolInfo[],
  members: { poolId: number; teamId: number }[],
  matchList: MatchInfo[],
  nameOf: (id: number) => string,
): PoolStandings[] {
  const config = stage.config as Partial<PoolStageConfig>;
  const tiebreakers = config.tiebreakers?.length ? config.tiebreakers : defaultTiebreakers(stage.matchFormat);
  return poolList.map((pool) => {
    const teamIds = members.filter((mm) => mm.poolId === pool.id).map((mm) => mm.teamId);
    const poolMatches = matchList.filter((m) => m.poolId === pool.id);
    const computed = computeStandings(teamIds, poolMatches, stage.matchFormat, tiebreakers, nameOf);
    return {
      pool,
      rows: applyOverride(computed, pool.rankOverride),
      completed: poolMatches.filter((m) => m.status === "final").length,
      total: poolMatches.length,
      overridden: !!pool.rankOverride?.length,
    };
  });
}

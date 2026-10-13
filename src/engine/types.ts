// Shared domain types. Pure — no DB or framework imports, so the engine stays testable.

/** One set's score: points for side A and side B. */
export interface SetScore {
  a: number;
  b: number;
}

/**
 * How a match is played.
 * - fixed_sets: every set is played (e.g. 2-set pool play); a 1–1 split is a valid result.
 * - best_of: play until one side wins a majority (e.g. best of 3).
 */
export interface MatchFormat {
  mode: "fixed_sets" | "best_of";
  /** Number of sets to play (fixed_sets) or the "best of" number (best_of). */
  sets: number;
  /** Target points per set, e.g. [25, 25, 15]. Last value repeats if shorter than `sets`. */
  targets: number[];
  winBy: number;
}

export const DEFAULT_POOL_FORMAT: MatchFormat = {
  mode: "fixed_sets",
  sets: 2,
  targets: [25, 25],
  winBy: 2,
};

export const DEFAULT_BEST_OF_3: MatchFormat = {
  mode: "best_of",
  sets: 3,
  targets: [25, 25, 15],
  winBy: 2,
};

export type TiebreakerKey =
  | "matchWinPct" // matches won / matches played
  | "setsWon" // raw sets won (useful for fixed-set formats)
  | "setRatio" // sets won / sets lost
  | "setPct" // sets won / sets played
  | "pointRatio" // points scored / points allowed
  | "pointDiff" // points scored - points allowed
  | "headToHead"; // only applied when exactly two teams remain tied

export const TIEBREAKER_LABELS: Record<TiebreakerKey, string> = {
  matchWinPct: "Match win %",
  setsWon: "Sets won",
  setRatio: "Set ratio",
  setPct: "Set win %",
  pointRatio: "Point ratio",
  pointDiff: "Point differential",
  headToHead: "Head-to-head",
};

/** Sensible default tiebreaker order for a given match format. */
export function defaultTiebreakers(format: MatchFormat): TiebreakerKey[] {
  return format.mode === "fixed_sets"
    ? ["setsWon", "pointDiff", "headToHead", "pointRatio"]
    : ["matchWinPct", "setRatio", "pointRatio", "headToHead"];
}

export type TournamentFormat = "pool_bracket" | "pool_swiss_bracket";

export interface TournamentSettings {
  format: TournamentFormat;
  /** Allow "best Nth-place teams across pools" to advance (compared by ratios). */
  advanceBestThirds: boolean;
  /** Estimated length of one match, used for court-queue time estimates. */
  defaultMatchMinutes: number;
  /** Minutes after which public pages show a stale-data warning. */
  staleAfterMinutes: number;
}

export const DEFAULT_SETTINGS: TournamentSettings = {
  format: "pool_bracket",
  advanceBestThirds: false,
  defaultMatchMinutes: 50,
  staleAfterMinutes: 3,
};

export interface PoolStageConfig {
  roundRobin: "full" | "partial";
  /** For partial round robin: matches per team. */
  matchesPerTeam?: number;
  tiebreakers: TiebreakerKey[];
}

export interface SwissStageConfig {
  rounds: number;
  tiebreakers: TiebreakerKey[];
  /** Stage whose results set the initial Swiss order (the pool stage). */
  sourceStageId: number;
  /** Team that sat out each round (index = round - 1), for odd team counts. */
  byes?: (number | null)[];
}

export interface BracketStageConfig {
  thirdPlace: boolean;
  /**
   * Which finishing places feed this bracket.
   * From pools: { from: 1, to: 2 } = 1st and 2nd from every pool, plus the best `bestOfNext`
   * teams from the next place (when "advance best next-place teams" is on).
   * From Swiss: places in the overall Swiss standings.
   */
  entry: { from: number; to: number; bestOfNext?: number };
  /** Stage whose standings seed this bracket (pool or Swiss). */
  sourceStageId: number;
}

export type StageConfig = PoolStageConfig | SwissStageConfig | BracketStageConfig;

/** Where a match slot's team comes from when it isn't fixed yet. */
export type SlotSource =
  | { kind: "team" } // team assigned directly
  | { kind: "seed"; seed: number }
  | { kind: "winner"; matchId: number }
  | { kind: "loser"; matchId: number }
  | { kind: "poolPlace"; poolId: number; place: number };

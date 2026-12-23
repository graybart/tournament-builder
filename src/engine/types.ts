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
  /**
   * Sets start at this score for both teams (e.g. 4 for "start at 4-4"). Scores are entered as
   * totals. A best-of-3 (or more) match's deciding set starts at 0-0 unless `startDecider` is on.
   */
  startAt?: number;
  /** The deciding set also starts at `startAt` (off: it starts at 0-0). */
  startDecider?: boolean;
  /** Hard cap: a set ends when a team reaches this, even by 1 (e.g. 29). */
  cap?: number | null;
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
  | "matchWinPct" // matches won / matches played (splits count half)
  | "matchWins" // raw matches won (splits count nothing)
  | "setsWon" // raw sets won (useful for fixed-set formats)
  | "setRatio" // sets won / sets lost
  | "setPct" // sets won / sets played
  | "pointRatio" // points scored / points allowed
  | "pointDiff" // points scored - points allowed
  | "headToHead"; // only applied when exactly two teams remain tied

export const TIEBREAKER_LABELS: Record<TiebreakerKey, string> = {
  matchWinPct: "Match win %",
  matchWins: "Matches won",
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
  /** @deprecated Moved to site settings (default) and each match's own minutes. */
  defaultMatchMinutes?: number;
  /** @deprecated Moved to site settings. */
  staleAfterMinutes?: number;
  /** Several divisions (e.g. 18 Open, 16 Club). Off: one division and no division picker anywhere. */
  multiDivision?: boolean;
  /** Advanced features: per-court stream links shown to viewers. */
  streamLinks?: boolean;
  /** Advanced features: live court scoreboards (devices like an ESP32, or another scoring app's live page). */
  liveScoreboards?: boolean;
  /** Mark a match Live when its court's console reports the first point (default on). */
  autoLive?: boolean;
  /** Event-day lock: schedule, format, teams, courts and divisions can't change (scores, Swiss draws, bracket lines and hub overrides still can). */
  locked?: boolean;
  /** Public home page layout (lib/homeBlocks HomeBlock[]; normalized when read). */
  home?: unknown;
  /** Who besides admins may report scores, and whether their scores wait for an admin. */
  reporting?: ReportingSettings;
}

export type ReportingMode = "scorers" | "password" | "links";

/**
 * Who besides admins may report scores: scorer accounts, anyone with the scoring password, or
 * per-match secret links (QR codes on score sheets). One mode at a time; admins always can.
 */
export interface ReportingSettings {
  mode?: ReportingMode;
  /** Scores from scorer accounts wait for an admin. */
  scorerApproval?: boolean;
  /** Scores sent with the scoring password wait for an admin. */
  passwordApproval?: boolean;
  /** Scores sent from match links wait for an admin. */
  linkApproval?: boolean;
  /** Match links also ask for the QR password. */
  linkPassword?: boolean;
  /** @deprecated before modes: kept so older settings still read. */
  scorers?: boolean;
  /** @deprecated */
  password?: boolean;
  /** @deprecated */
  links?: boolean;
  /** @deprecated */
  approval?: boolean;
}

export const DEFAULT_SETTINGS: TournamentSettings = {
  format: "pool_bracket",
  advanceBestThirds: false,
};

/** When and where a round (or wave) is played. */
export interface RoundSchedule {
  /** Earliest start, local time "YYYY-MM-DDTHH:MM" (matches are pinned to not start before it). */
  start?: string | null;
  /** Courts to use, in order (match i goes on courtIds[i % n]). Empty = let the scheduler choose. */
  courtIds?: number[];
}

export interface PoolStageConfig {
  /** Format-builder block this stage was built from. */
  planBlock?: string;
  roundRobin: "full" | "partial";
  /** For partial round robin: matches per team. */
  matchesPerTeam?: number;
  tiebreakers: TiebreakerKey[];
  /** Only these division seeds play pool play (e.g. 17–24); default: every team. */
  entrySeeds?: { from: number; to: number } | null;
  /** Custom match order by pool position, with optional ref position: [a, b, ref]. */
  order?: [number, number, number | null][] | null;
  /** Minutes between matches on a pool's court; pins each match to start no earlier than that slot. */
  slotMinutes?: number | null;
  /** How same-place teams from different pools are compared ("best 1st", "best 2nd"…). */
  crossPool?: TiebreakerKey[] | null;
}

/** Who refs the matches of a wave. */
export type RefRule =
  | { kind: "none" }
  /** Team in that seed line / slot, one per match in order. */
  | { kind: "slots"; slots: BracketSlot[] }
  /** Winners/losers of another wave's matches, one per match in order (same court order). */
  | { kind: "wave"; round: number; wave: number; result: "winner" | "loser" }
  /** One ref per match: a slot, or the winner/loser of a given match (1-based, court order) of an earlier wave. */
  | { kind: "each"; refs: (EachRef | null)[] };

export type EachRef = { slot: BracketSlot } | { round: number; wave: number; match: number; result: "winner" | "loser" };

export interface SwissWave {
  label: string;
  schedule?: RoundSchedule;
  refs?: RefRule;
  /** Record group this wave plays (later rounds). Unset: groups fill waves fewest wins first. */
  group?: { wins: number; losses: number } | null;
}

export interface SwissRoundConfig {
  /** Match format for this round (default: the stage format). */
  format?: MatchFormat | null;
  /** Waves in play order. Round 1: pairs alternate between waves. Later rounds: one wave per record group, fewest wins first. */
  waves?: SwissWave[];
  /** Expected minutes per match this round. */
  minutes?: number | null;
}

/** A proposed (not yet published) draw for the next round. */
export interface SwissDraw {
  round: number;
  groups: { wins: number; losses: number; teamIds: number[]; pairs: [number, number][]; rematches: number }[];
  bye: number | null;
}

export interface SwissStageConfig {
  /** Format-builder block this stage was built from. */
  planBlock?: string;
  /** Expected minutes per match (rounds can override). */
  matchMinutes?: number | null;
  rounds: number;
  tiebreakers: TiebreakerKey[];
  /** Stage whose results set the initial Swiss order (the pool stage). Not used with `entry`. */
  sourceStageId?: number | null;
  /** Swiss teams come straight from these lines (e.g. division seeds 1–16) instead of pool results. */
  entry?: BracketSlot[] | null;
  /** Team that sat out each round (index = round - 1), for odd team counts. */
  byes?: (number | null)[];
  /** standings: nearest-ranked unplayed opponent. draw: random within each W-L record group. */
  pairing?: "standings" | "draw";
  /** Round 1 pairing: standings (1v2…) or fold (1 vs n/2+1, 2 vs n/2+2…). */
  round1?: "standings" | "fold";
  /** Teams with this many losses stop playing Swiss (e.g. 2). */
  eliminateAtLosses?: number | null;
  /** Avoid rematches in draws (re-draw when possible). Default true. */
  avoidRematches?: boolean;
  roundConfigs?: SwissRoundConfig[];
  /** Match numbers held for rounds not drawn yet, by "round:wave" (in match order). */
  reservedNumbers?: Record<string, number[]> | null;
  /** How the final Swiss order is computed for later stages. */
  ranking?: {
    /** tiers: wins×10 (+1 for playing in the top group of the last round), then `tiebreakers`. */
    mode: "standings" | "tiers";
    tiebreakers?: TiebreakerKey[];
    /** Swap seeds 3 and 4 if seed 1's last opponent landed at 4 (keeps them apart until the final). */
    separateFinalOpponents?: boolean;
  } | null;
  /** Draw waiting to be published. */
  pendingDraw?: SwissDraw | null;
  /** Other stages this one waits on (for time estimates). */
  dependsOn?: number[] | null;
}

export interface BracketStageConfig {
  /** Format-builder block this stage was built from. */
  planBlock?: string;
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
  /**
   * fixed: every bracket line is tied to a finishing place ("1st Pool A"), so teams know their
   * next match before pool play ends (like AES/Otto). ranked: places are filled by ranking teams
   * across pools when standings are known. Older brackets without this field are "ranked".
   */
  seeding?: "fixed" | "ranked";
  /** Only play the first N rounds (1 = a single round of matches, e.g. a play-in). */
  roundsToPlay?: number | null;
  /** Format per round (index 0 = first round); default: the stage format. */
  roundFormats?: (MatchFormat | null)[] | null;
  /** When/where each round is played (index 0 = first round). */
  schedule?: (RoundSchedule | null)[] | null;
  /**
   * Re-arrange these lines' teams (fewest changes) so first-round opponents haven't met before
   * ("previous": any earlier match; "pool": same pool).
   */
  rematchGuard?: { lines: number[]; scope: "previous" | "pool" } | null;
  /** Other stages this one waits on besides `sourceStageId` (e.g. a play-in fed by Swiss and pools). */
  dependsOn?: number[] | null;
}

/** What a fixed bracket (or Swiss entry) line is tied to. */
export type BracketSlot =
  | { kind: "place"; poolId: number; place: number } // e.g. 1st in Pool A
  | { kind: "bestOf"; place: number; rank: number; stageId?: number } // e.g. the 2nd-best 3rd-place team across pools
  | { kind: "rank"; place: number; stageId?: number } // e.g. 5th in the Swiss final order
  | { kind: "seed"; seed: number } // the team with this division seed
  | { kind: "result"; matchId: number; result: "winner" | "loser" } // winner/loser of a match (any stage)
  | { kind: "team"; teamId: number }; // a specific team

export type StageConfig = PoolStageConfig | SwissStageConfig | BracketStageConfig;

/** Where a match slot's team comes from when it isn't fixed yet. */
export type SlotSource =
  | { kind: "team" } // team assigned directly
  | { kind: "seed"; seed: number }
  | { kind: "winner"; matchId: number }
  | { kind: "loser"; matchId: number }
  | { kind: "poolPlace"; poolId: number; place: number }
  | { kind: "slot"; slot: BracketSlot }; // anything a bracket line can be (used for refs)

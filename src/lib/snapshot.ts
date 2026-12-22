// The public snapshot: everything the public site shows, in one JSON document per revision.
// Pure types and helpers only — safe to import from client components.
import type { StandingRow } from "@/engine/standings";
import type { BracketSlot, MatchFormat, SetScore, SlotSource } from "@/engine/types";

/** Bump when the snapshot's shape changes, so CDN-cached copies of the old shape aren't reused. */
export const SNAPSHOT_VERSION = 3;

export interface SnapMatch {
  id: number;
  number: number;
  stageId: number;
  poolId: number | null;
  round: number;
  pos: number | null;
  a: number | null;
  b: number | null;
  work: number | null;
  aSrc: SlotSource | null;
  bSrc: SlotSource | null;
  courtId: number | null;
  queue: number | null;
  /** ISO times. `est` is the stored estimate; clients re-estimate with the current time. */
  est: string | null;
  notBefore: string | null;
  start: string | null;
  end: string | null;
  status: "scheduled" | "live" | "final";
  sets: SetScore[];
  /** When a finalized score was last corrected. */
  changedAt: string | null;
  /** When the result was first finalized. */
  fin?: string | null;
  review: boolean;
  /** Match-specific stream link (overrides the court's). */
  stream: string | null;
  /** Own format when it differs from the stage's. */
  fmt: MatchFormat | null;
  /** Short name like "1A" or "PI2". */
  tag: string | null;
  /** This match's expected minutes, when it differs from the usual length. */
  min?: number | null;
  /** What an open side or the work slot waits on ("Winner of M39", "3rd Swiss"). */
  aLabel?: string | null;
  bLabel?: string | null;
  workLabel?: string | null;
  /** A Swiss match not drawn yet (negative id, no teams), shown at its held number. */
  ph?: boolean;
}

export interface SnapStage {
  id: number;
  divisionId: number;
  type: "pool" | "swiss" | "bracket";
  name: string;
  order: number;
  format: MatchFormat;
  startsAt: string | null;
  /** Bracket or Swiss: which stage seeds it. */
  sourceStageId: number | null;
  /** Swiss: rounds planned and byes per round. */
  rounds: number | null;
  byes: (number | null)[];
  /** Bracket: which places qualify, and how lines are filled. */
  entry: { from: number; to: number; bestOfNext?: number } | null;
  seeding: "fixed" | "ranked" | null;
}

export interface SnapSeed {
  seed: number;
  teamId: number | null;
  label: string;
  /** Fixed brackets: the finishing place this line is tied to. */
  slot: BracketSlot | null;
}

export interface SnapPool {
  id: number;
  stageId: number;
  name: string;
  teamIds: number[];
  standings: StandingRow[];
  completed: number;
  total: number;
  overridden: boolean;
}

export interface Snapshot {
  rev: number;
  /** Last organizer change. */
  updatedAt: string;
  /** When this snapshot was built (server clock). */
  generatedAt: string;
  tournament: {
    name: string;
    slug: string;
    venue: string;
    startDate: string;
    endDate: string;
    timezone: string;
    staleAfterMinutes: number;
    minutesPerMatch: number;
    multiDivision: boolean;
    about: string;
    logoUrl: string;
    /** Home page blocks, in order (see lib/homeBlocks). Older snapshots may not have it. */
    home?: import("./homeBlocks").HomeBlock[];
  };
  divisions: { id: number; name: string; code: string; courtIds: number[] }[];
  /** `score`: another app's live score page for the court (live scoreboards on). */
  courts: { id: number; name: string; stream: string | null; score?: string | null }[];
  teams: { id: number; name: string; club: string; divisionId: number }[];
  stages: SnapStage[];
  pools: SnapPool[];
  matches: SnapMatch[];
  seeds: Record<number, SnapSeed[]>;
  swiss: Record<number, StandingRow[]>;
}

export const toDate = (s: string | null | undefined) => (s ? new Date(s) : null);

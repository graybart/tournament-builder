// The public snapshot: everything the public site shows, in one JSON document per revision.
// Pure types and helpers only — safe to import from client components.
import type { StandingRow } from "@/engine/standings";
import type { MatchFormat, SetScore, SlotSource } from "@/engine/types";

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
  review: boolean;
  /** Match-specific stream link (overrides the court's). */
  stream: string | null;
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
  };
  divisions: { id: number; name: string; code: string; courtIds: number[] }[];
  courts: { id: number; name: string; stream: string | null }[];
  teams: { id: number; name: string; club: string; divisionId: number }[];
  stages: SnapStage[];
  pools: SnapPool[];
  matches: SnapMatch[];
  seeds: Record<number, { seed: number; teamId: number | null; label: string }[]>;
  swiss: Record<number, StandingRow[]>;
}

export const toDate = (s: string | null | undefined) => (s ? new Date(s) : null);

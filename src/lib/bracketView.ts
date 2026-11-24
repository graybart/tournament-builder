// Turn a bracket stage's rows into display data. Pure; shared by admin and public pages.
import { outcome, roundName } from "@/engine/bracket";
import { matchResult } from "@/engine/score";
import type { MatchFormat, SetScore, SlotSource } from "@/engine/types";
import { formatTime } from "./time";

export interface BVSide {
  teamId: number | null;
  name: string;
  /** Placeholder text when the team isn't known yet ("1st Pool A", "Winner M14"). */
  placeholder: boolean;
  seed: number | null;
  setsWon: number | null;
  winner: boolean;
}

export interface BVMatch {
  id: number;
  number: number;
  court: string;
  time: string;
  status: "scheduled" | "live" | "final";
  sets: SetScore[];
  a: BVSide;
  b: BVSide;
  updated: boolean;
  needsReview: boolean;
  reviewReason: string | null;
  thirdPlace: boolean;
}

export interface BVRound {
  name: string;
  matches: BVMatch[];
}

interface Row {
  id: number;
  number: number;
  round: number;
  bracketPos: number | null;
  teamAId: number | null;
  teamBId: number | null;
  teamASource: SlotSource | null;
  teamBSource: SlotSource | null;
  courtId: number | null;
  estStart: Date | null;
  actualStart: Date | null;
  status: "scheduled" | "live" | "final";
  sets: SetScore[];
  scoreChangedAt: Date | null;
  needsReview: boolean;
  reviewReason: string | null;
  matchFormat?: MatchFormat | null;
  label?: string | null;
}

export function buildBracketRounds(
  rows: Row[],
  format: MatchFormat,
  seeds: { seed: number; teamId: number | null; label: string }[],
  teamName: (id: number) => string,
  courtName: (id: number | null) => string,
  tz: string,
  now: Date = new Date(),
  updatedWithinMs = 15 * 60_000,
): BVRound[] {
  if (!rows.length) return [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const seedOfTeam = new Map(seeds.filter((s) => s.teamId).map((s) => [s.teamId!, s.seed]));
  const seedLabel = new Map(seeds.map((s) => [s.seed, s]));
  const totalRounds = Math.max(...rows.map((r) => r.round));
  const isThird = (r: Row) =>
    r.round === totalRounds &&
    r.teamASource?.kind === "loser" &&
    r.teamBSource?.kind === "loser";

  const side = (r: Row, which: "A" | "B"): BVSide => {
    const teamId = which === "A" ? r.teamAId : r.teamBId;
    const src = which === "A" ? r.teamASource : r.teamBSource;
    const res = r.sets.length ? matchResult(r.sets, r.matchFormat ?? format) : null;
    const o = outcome(r, format);
    let name: string;
    let placeholder = false;
    if (teamId) name = teamName(teamId);
    else {
      placeholder = true;
      if (src?.kind === "seed") {
        const s = seedLabel.get(src.seed);
        name = s?.label ? `${s.label} (#${src.seed})` : `Seed ${src.seed}`;
      } else if (src?.kind === "winner" || src?.kind === "loser") {
        const f = byId.get(src.matchId);
        name = `${src.kind === "winner" ? "Winner" : "Loser"} of M${f?.number ?? "?"}`;
      } else name = "Not set";
    }
    return {
      teamId,
      name,
      placeholder,
      seed: teamId ? (seedOfTeam.get(teamId) ?? null) : src?.kind === "seed" ? src.seed : null,
      setsWon: res ? (which === "A" ? res.setsA : res.setsB) : null,
      winner: !!o && o.winner === teamId,
    };
  };

  const toMatch = (r: Row): BVMatch => ({
    id: r.id,
    number: r.number,
    court: courtName(r.courtId),
    time: formatTime(r.actualStart ?? r.estStart, tz),
    status: r.status,
    sets: r.sets,
    a: side(r, "A"),
    b: side(r, "B"),
    updated: !!r.scoreChangedAt && now.getTime() - r.scoreChangedAt.getTime() < updatedWithinMs,
    needsReview: r.needsReview,
    reviewReason: r.reviewReason,
    thirdPlace: isThird(r),
  });

  const rounds: BVRound[] = [];
  for (let round = 1; round <= totalRounds; round++) {
    const inRound = rows.filter((r) => r.round === round && !isThird(r)).sort((a, b) => (a.bracketPos ?? 0) - (b.bracketPos ?? 0));
    if (inRound.length) rounds.push({ name: roundName(round, totalRounds), matches: inRound.map(toMatch) });
  }
  const third = rows.find(isThird);
  if (third) rounds.push({ name: roundName(totalRounds, totalRounds, true), matches: [toMatch(third)] });
  return rounds;
}

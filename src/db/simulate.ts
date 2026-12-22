// Play matches with plausible scores (used by tests and the demo seed). Stronger seed usually wins.
import { eq } from "drizzle-orm";
import type { Tx } from "./client";
import { matches, stages, teams } from "./schema";
import { saveScore } from "./scores";
import { setStart, setsToWin } from "@/engine/score";
import type { MatchFormat, SetScore } from "@/engine/types";

/** Sets for a match where `aWins` decides each set's winner. Scores are totals (start-at included). */
export function sampleSets(format: MatchFormat, aWins: (set: number) => boolean, rand: () => number = Math.random): SetScore[] {
  const out: SetScore[] = [];
  const n = format.mode === "fixed_sets" ? format.sets : format.sets;
  let a = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    if (format.mode === "best_of" && (a >= setsToWin(format) || b >= setsToWin(format))) break;
    const target = format.targets[Math.min(i, format.targets.length - 1)] ?? 25;
    const start = setStart(format, i);
    const lose = Math.max(start, Math.min(target - 2, start + 8 + Math.floor(rand() * (target - start - 9))));
    const w = aWins(i);
    out.push(w ? { a: target, b: lose } : { a: lose, b: target });
    if (w) a++;
    else b++;
  }
  return out;
}

/** Finish a match: the team with the better (lower) seed wins with probability `pFavorite`. */
export async function playMatch(tx: Tx, tournamentId: number, matchId: number, rand: () => number = Math.random, pFavorite = 0.8, now = new Date()) {
  const [row] = await tx.select({ m: matches, format: stages.matchFormat }).from(matches).innerJoin(stages, eq(stages.id, matches.stageId)).where(eq(matches.id, matchId));
  if (!row || !row.m.teamAId || !row.m.teamBId) throw new Error(`Match ${matchId} has no teams yet.`);
  const ts = await tx.select({ id: teams.id, seed: teams.seed }).from(teams).where(eq(teams.tournamentId, tournamentId));
  const seed = new Map(ts.map((t) => [t.id, t.seed ?? 99]));
  const aFav = seed.get(row.m.teamAId)! <= seed.get(row.m.teamBId)!;
  const format = row.m.matchFormat ?? row.format;
  const favWinsMatch = rand() < pFavorite;
  const aTakes = aFav === favWinsMatch;
  // Fixed-set formats: occasionally split.
  const sets = sampleSets(format, (i) => (format.mode === "fixed_sets" && i === 1 && rand() < 0.2 ? !aTakes : aTakes), rand);
  await saveScore(tx, tournamentId, { matchId, sets, status: "final", expectedVersion: row.m.version, actor: "Simulator", now });
}

// Set and match scoring. Pure functions.
import type { MatchFormat, SetScore } from "./types";

/** Is set index i (0-based) the deciding set of a best-of-3 (or longer) match? */
export function isDecidingSet(format: MatchFormat, i: number): boolean {
  return format.mode === "best_of" && format.sets >= 3 && i === format.sets - 1;
}

/** The score both teams start set index i at (0-based): the format's start, but 0 for a deciding set. */
export function setStart(format: MatchFormat, i: number): number {
  const s = format.startAt ?? 0;
  return s && isDecidingSet(format, i) && !format.startDecider ? 0 : s;
}

/** Target points for set index i (0-based); the last target repeats. */
export function setTarget(format: MatchFormat, i: number): number {
  return format.targets[Math.min(i, format.targets.length - 1)] ?? 25;
}

/** Sets needed to win a best-of match. */
export function setsToWin(format: MatchFormat): number {
  return Math.floor(format.sets / 2) + 1;
}

/** Winner of one set by points, or null for a tie. */
export function setWinner(s: SetScore): "A" | "B" | null {
  return s.a > s.b ? "A" : s.b > s.a ? "B" : null;
}

export interface MatchResult {
  setsA: number;
  setsB: number;
  pointsA: number;
  pointsB: number;
  /** Null when sets are split (fixed-set formats) or the match isn't decided. */
  winner: "A" | "B" | null;
  /** True when the expected number of sets has been played / someone has clinched. */
  complete: boolean;
}

export function matchResult(sets: SetScore[], format: MatchFormat): MatchResult {
  let setsA = 0;
  let setsB = 0;
  let pointsA = 0;
  let pointsB = 0;
  for (const s of sets) {
    pointsA += s.a;
    pointsB += s.b;
    const w = setWinner(s);
    if (w === "A") setsA++;
    else if (w === "B") setsB++;
  }
  if (format.mode === "best_of") {
    const need = setsToWin(format);
    const winner = setsA >= need ? "A" : setsB >= need ? "B" : null;
    return { setsA, setsB, pointsA, pointsB, winner, complete: winner !== null };
  }
  const complete = sets.length >= format.sets;
  const winner = setsA > setsB ? "A" : setsB > setsA ? "B" : null;
  return { setsA, setsB, pointsA, pointsB, winner: complete ? winner : null, complete };
}

/**
 * Problems with entered set scores. Hard errors block saving; warnings can be overridden
 * (e.g. a point cap the software doesn't know about, or a set stopped for time).
 */
export function validateSets(
  sets: SetScore[],
  format: MatchFormat,
): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  sets.forEach((s, i) => {
    const n = i + 1;
    if (![s.a, s.b].every((x) => Number.isInteger(x) && x >= 0 && x <= 99)) {
      errors.push(`Set ${n}: scores must be whole numbers from 0 to 99.`);
      return;
    }
    if (s.a === s.b) {
      errors.push(`Set ${n} is tied ${s.a}–${s.b}; a set needs a winner.`);
      return;
    }
    const target = setTarget(format, i);
    const hi = Math.max(s.a, s.b);
    const lo = Math.min(s.a, s.b);
    const start = setStart(format, i);
    const cap = format.cap ?? null;
    if (start > 0 && lo < start) {
      warnings.push(`Set ${n} (${hi}–${lo}): sets start at ${start}-${start}, so neither score should be below ${start}. Enter totals including the start.`);
    } else if (cap && hi > cap) warnings.push(`Set ${n} (${hi}–${lo}) went past the cap of ${cap}.`);
    else if (cap && hi === cap && hi > target) {
      // Reaching the cap ends the set even by one point.
    } else if (hi < target) warnings.push(`Set ${n} ended ${hi}–${lo}, below ${target}.`);
    else if (hi - lo < format.winBy) warnings.push(`Set ${n} (${hi}–${lo}) wasn't won by ${format.winBy}.`);
    else if (hi > target && hi - lo !== format.winBy) {
      warnings.push(`Set ${n} went past ${target} (${hi}–${lo}) but the margin isn't exactly ${format.winBy}.`);
    }
  });
  if (format.mode === "fixed_sets" && sets.length > format.sets) {
    errors.push(`This format plays ${format.sets} set${format.sets === 1 ? "" : "s"}; ${sets.length} were entered.`);
  }
  if (format.mode === "best_of") {
    if (sets.length > format.sets) errors.push(`Best of ${format.sets} can't have ${sets.length} sets.`);
    // Sets entered after someone already clinched.
    const need = setsToWin(format);
    let a = 0;
    let b = 0;
    for (let i = 0; i < sets.length; i++) {
      if (a >= need || b >= need) {
        errors.push(`Set ${i + 1} was entered after the match was already decided.`);
        break;
      }
      const w = setWinner(sets[i]!);
      if (w === "A") a++;
      if (w === "B") b++;
    }
  }
  return { errors, warnings };
}

export function formatSets(sets: SetScore[]): string {
  return sets.map((s) => `${s.a}–${s.b}`).join(", ");
}

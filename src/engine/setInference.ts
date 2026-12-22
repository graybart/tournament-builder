// Work out a match's sets from the stream of scores a court's console reported.
// Pure functions. The console's own set number and sets-won are never trusted for the result:
// scorers forget SET +1 and forget to reset between sets. They're only compared, to flag problems.
import { matchResult, setStart, setTarget } from "./score";
import type { MatchFormat } from "./types";

/** One score change from the console (points in the set as displayed, home/away = HOME/GUEST). */
export interface ConsoleScore {
  home: number;
  away: number;
  /** What the console says: set number and sets won. Used only for mismatch warnings. */
  set?: number | null;
  hs?: number | null;
  as?: number | null;
}

export interface HomeAway {
  home: number;
  away: number;
}

export type IssueKind =
  /** Points kept counting after a set ended; the console wasn't reset to 0–0. */
  | "not_reset"
  /** The score went back to about 0–0 before anyone won the set. */
  | "midset_reset"
  /** The console's set number doesn't match the set being played. */
  | "set_number"
  /** The console's sets-won numbers don't match the finished sets. */
  | "sets_won"
  /** Points were scored after the match was already decided, without a reset. */
  | "after_match";

export interface Issue {
  kind: IssueKind;
  /** 1-based set the issue is about. */
  set: number;
  message: string;
}

export interface Derived {
  /** Finished sets, in order. */
  sets: HomeAway[];
  /** Points in the set being played (0–0 between sets). */
  current: HomeAway;
  /** 1-based number of the set being played (or the last set, once the match is over). */
  setNo: number;
  /** The match is decided by the sets so far. */
  over: boolean;
  winner: "home" | "away" | null;
  /** Index into the input where the next match starts: the console reset after this match ended, once a point follows it. */
  nextMatchFrom: number | null;
  issues: Issue[];
  /** Raw values of the latest score, for display next to the derived ones. */
  raw: ConsoleScore | null;
}

/** A score this low on both sides counts as "back to the start" (a reset). */
const nearStart = (s: HomeAway, startAt: number) => s.home <= startAt + 2 && s.away <= startAt + 2;

/** Has a set with this score ended under the format (target with a lead, or the cap)? */
export function setEnded(s: HomeAway, format: MatchFormat, setIndex: number): boolean {
  const target = setTarget(format, setIndex);
  const hi = Math.max(s.home, s.away);
  const lead = Math.abs(s.home - s.away);
  if (format.cap && hi >= format.cap && lead >= 1) return true;
  return hi >= target && lead >= (format.winBy ?? 2);
}

const toAB = (sets: HomeAway[]) => sets.map((s) => ({ a: s.home, b: s.away }));

/**
 * Replay a match's console scores (oldest first) and derive its sets.
 *
 * A set ends when a team reaches the target with the win-by lead (or the cap). It's confirmed when
 * the score then drops back toward the start. If instead the score keeps going up, the scorer
 * didn't reset: the set still ended there, and the new set counts from that score. A one- or
 * two-point drop is a correction, not a reset.
 */
export function inferSets(scores: ConsoleScore[], format: MatchFormat): Derived {
  // Resets are recognized near the highest starting score; each set counts from its own start.
  const startAt = format.startAt ?? 0;
  const start = (i: number) => setStart(format, i);
  const done: HomeAway[] = [];
  const issues: Issue[] = [];
  let base: HomeAway = { home: 0, away: 0 }; // console value where the current set started (not reset)
  let ended: { score: HomeAway; raw: HomeAway } | null = null; // current set reached its end condition
  let cur: HomeAway = { home: start(0), away: start(0) };
  let prevRaw: HomeAway | null = null;
  let overAt: number | null = null;
  let nextMatchFrom: number | null = null;
  let resetAt: number | null = null; // where the console was reset after the match ended

  const decided = (sets: HomeAway[]) => matchResult(toAB(sets), format).complete;
  const lastSets = () => (ended ? [...done, ended.score] : done);

  for (let i = 0; i < scores.length; i++) {
    const raw: HomeAway = { home: scores[i]!.home, away: scores[i]!.away };

    // The match is over: anything now is either the console being reset for the next match,
    // or points that shouldn't be there.
    if (overAt !== null && resetAt === null && prevRaw && raw.home + raw.away < prevRaw.home + prevRaw.away && !nearStart(raw, startAt)) {
      // The last point was taken back: the match isn't over yet.
      overAt = null;
      ended = null;
    }
    if (overAt !== null) {
      // The console was reset (back near the start) and then a point was scored: the next match
      // starts at the reset, so it keeps its starting score.
      if (resetAt !== null && raw.home + raw.away > scores[resetAt]!.home + scores[resetAt]!.away) {
        nextMatchFrom = resetAt;
        break;
      }
      if (nearStart(raw, startAt)) {
        if (resetAt === null || raw.home + raw.away < scores[resetAt]!.home + scores[resetAt]!.away) resetAt = i;
      } else if (resetAt !== null) {
        nextMatchFrom = resetAt;
        break;
      } else if (prevRaw && raw.home + raw.away > prevRaw.home + prevRaw.away) {
        if (!issues.some((x) => x.kind === "after_match"))
          issues.push({ kind: "after_match", set: done.length + (ended ? 1 : 0), message: `Points were added after the match was over (${raw.home}–${raw.away}) without resetting the console.` });
      }
      prevRaw = raw;
      continue;
    }

    const dropped = prevRaw !== null && raw.home + raw.away < prevRaw.home + prevRaw.away;
    const bigDrop = dropped && (nearStart(raw, startAt) || prevRaw!.home + prevRaw!.away - (raw.home + raw.away) >= 6);

    if (ended) {
      if (bigDrop) {
        // Reset after the set ended: the normal case.
        done.push(ended.score);
        ended = null;
        base = { home: 0, away: 0 };
      } else if (dropped) {
        // A point taken back: the set isn't over after all.
        ended = null;
      } else if (raw.home !== ended.raw.home || raw.away !== ended.raw.away) {
        // Kept counting on top of the old set.
        done.push(ended.score);
        issues.push({
          kind: "not_reset",
          set: done.length,
          message: `Set ${done.length} ended ${ended.score.home}–${ended.score.away}, but the console wasn't reset; set ${done.length + 1} is counted from there.`,
        });
        base = { home: ended.raw.home - start(done.length), away: ended.raw.away - start(done.length) };
        ended = null;
      }
    } else if (bigDrop && prevRaw && prevRaw.home + prevRaw.away > 2 * start(done.length) + 4) {
      issues.push({
        kind: "midset_reset",
        set: done.length + 1,
        message: `The score went from ${prevRaw.home - base.home}–${prevRaw.away - base.away} back to ${raw.home}–${raw.away} in set ${done.length + 1} before anyone won it.`,
      });
      base = { home: 0, away: 0 };
    }

    cur = { home: Math.max(0, raw.home - base.home), away: Math.max(0, raw.away - base.away) };
    if (!ended && setEnded(cur, format, done.length)) {
      ended = { score: cur, raw };
      if (decided([...done, cur])) overAt = i;
    }
    prevRaw = raw;
  }

  const sets = lastSets();
  const over = overAt !== null;
  const res = matchResult(toAB(sets), format);
  const winner = over ? (res.winner === "A" ? "home" : res.winner === "B" ? "away" : null) : null;
  const current = ended || over ? { home: 0, away: 0 } : cur;
  const setNo = over ? sets.length : done.length + 1;

  // Compare with what the console itself shows (latest values only, and only once play has moved on,
  // so a scorer who presses SET +1 a moment after the reset isn't flagged).
  const lastIdx = nextMatchFrom !== null ? nextMatchFrom - 1 : scores.length - 1;
  const last = lastIdx >= 0 ? scores[lastIdx]! : null;
  if (last && !over && !ended) {
    const settled = current.home + current.away - 2 * start(setNo - 1) >= 3;
    if (settled && last.set && last.set !== setNo)
      issues.push({ kind: "set_number", set: setNo, message: `Set ${setNo} is being played, but the console shows set ${last.set}.` });
    const wonH = done.filter((s) => s.home > s.away).length;
    const wonA = done.filter((s) => s.away > s.home).length;
    if (settled && last.hs != null && last.as != null && (last.hs !== wonH || last.as !== wonA))
      issues.push({ kind: "sets_won", set: setNo, message: `Sets won should be ${wonH}–${wonA}, but the console shows ${last.hs}–${last.as}.` });
  }

  return { sets, current, setNo, over, winner, nextMatchFrom, issues, raw: last };
}

/**
 * Is HOME team A in set `i` (0-based)? `sides` holds per-set answers; a set without one keeps the
 * previous set's sides, and set 1 defaults to HOME = team A.
 */
export function homeIsA(sides: readonly boolean[], i: number): boolean {
  for (let k = Math.min(i, sides.length - 1); k >= 0; k--) if (typeof sides[k] === "boolean") return sides[k]!;
  return true;
}

/** Sides with set `i` changed; earlier sets are written out so they keep their current sides. */
export function withSide(sides: readonly boolean[], i: number, value: boolean): boolean[] {
  const out = Array.from({ length: i }, (_, k) => homeIsA(sides, k));
  out[i] = value;
  // Later sets that were set explicitly stay as they were.
  for (let k = i + 1; k < sides.length; k++) out[k] = sides[k]!;
  return out;
}

/** Sets as team A/B scores, using each set's sides. */
export function toTeamSets(sets: HomeAway[], sides: readonly boolean[] = []): { a: number; b: number }[] {
  return sets.map((s, i) => (homeIsA(sides, i) ? { a: s.home, b: s.away } : { a: s.away, b: s.home }));
}

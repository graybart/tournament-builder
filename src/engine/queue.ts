// Court-queue time estimates and schedule conflict detection. Pure functions.

export interface QueueItem {
  id: number;
  status: "scheduled" | "live" | "final";
  actualStart?: Date | null;
  actualEnd?: Date | null;
  /** Organizer-pinned earliest start ("not before 10:30"). */
  notBefore?: Date | null;
  /** The match's stage start; nothing in that stage starts earlier. */
  stageStart?: Date | null;
}

export interface Estimate {
  start: Date;
  end: Date;
}

const MIN = 60_000;
const maxDate = (...ds: (Date | null | undefined)[]) =>
  new Date(Math.max(...ds.filter((d): d is Date => !!d).map((d) => d.getTime())));

/**
 * Estimate start/end times for one court's queue, in queue order.
 * - A match starts when the previous one ends, but never before its stage start or pinned time.
 * - Real start/end times override estimates once a match is live/final.
 * - With `now`: a live match running long is assumed to end no earlier than now, and a scheduled
 *   match can't be estimated to start in the past. This keeps public times honest as the day slips.
 */
export function estimateQueue(items: QueueItem[], minutesPerMatch: number, now?: Date): Map<number, Estimate> {
  const out = new Map<number, Estimate>();
  let cursor: Date | null = null;
  for (const it of items) {
    let start: Date;
    if (it.actualStart && it.status !== "scheduled") {
      start = it.actualStart;
    } else {
      start = maxDate(cursor, it.stageStart, it.notBefore);
      if (Number.isNaN(start.getTime())) start = now ?? new Date(0); // nothing to anchor on
      if (now && it.status === "scheduled" && start < now) start = now;
    }
    let end: Date;
    if (it.status === "final" && it.actualEnd) {
      end = it.actualEnd;
    } else {
      end = new Date(start.getTime() + minutesPerMatch * MIN);
      if (now && it.status === "live" && end < now) end = now;
    }
    out.set(it.id, { start, end });
    cursor = end;
  }
  return out;
}

// ---------- conflicts ----------

export interface ScheduledMatch {
  id: number;
  number: number;
  courtId: number | null;
  queueOrder: number | null;
  teamAId: number | null;
  teamBId: number | null;
  workTeamId: number | null;
  start: Date | null;
  end: Date | null;
}

export type ConflictKind = "double_booked" | "back_to_back_courts" | "three_in_a_row" | "back_to_back" | "unassigned";

export interface Conflict {
  kind: ConflictKind;
  severity: "error" | "warning" | "info";
  teamId: number | null;
  matchIds: number[];
  message: string;
}

/**
 * Find schedule problems.
 * - error   double_booked: a team is in two places at once (playing or working) — time overlap.
 * - warning back_to_back_courts: a team must go straight from one court to another with no break.
 * - warning three_in_a_row: a team plays three matches with no break.
 * - info    back_to_back: plays two in a row on the same court (normal in 4-team pools).
 * - warning unassigned: a match has no court.
 * `gapMinutes` is how close two matches must be to count as "no break" (estimates are fuzzy).
 */
export function findConflicts(
  matches: ScheduledMatch[],
  teamName: (id: number) => string,
  gapMinutes = 5,
): Conflict[] {
  const out: Conflict[] = [];
  const gap = gapMinutes * MIN;

  for (const m of matches) {
    if (m.courtId === null) {
      out.push({ kind: "unassigned", severity: "warning", teamId: null, matchIds: [m.id], message: `M${m.number} has no court.` });
    }
  }

  type Duty = { m: ScheduledMatch; role: "play" | "work" };
  const duties = new Map<number, Duty[]>();
  const add = (team: number | null, d: Duty) => {
    if (team === null) return;
    const list = duties.get(team) ?? [];
    list.push(d);
    duties.set(team, list);
  };
  for (const m of matches) {
    add(m.teamAId, { m, role: "play" });
    add(m.teamBId, { m, role: "play" });
    add(m.workTeamId, { m, role: "work" });
  }

  for (const [teamId, list] of duties) {
    const name = teamName(teamId);
    const timed = list.filter((d) => d.m.start && d.m.end).sort((x, y) => x.m.start!.getTime() - y.m.start!.getTime());

    // Overlaps: any two duties whose intervals intersect (by more than a minute).
    for (let i = 0; i < timed.length; i++) {
      for (let j = i + 1; j < timed.length; j++) {
        const a = timed[i]!;
        const b = timed[j]!;
        if (b.m.start!.getTime() >= a.m.end!.getTime() - MIN) break;
        if (a.m.id === b.m.id) continue; // e.g. listed as both player and worker — caught below
        out.push({
          kind: "double_booked",
          severity: "error",
          teamId,
          matchIds: [a.m.id, b.m.id],
          message: `${name} is double-booked: ${a.role === "play" ? "plays" : "works"} M${a.m.number} and ${
            b.role === "play" ? "plays" : "works"
          } M${b.m.number} at the same time.`,
        });
      }
    }
    // Same match twice (playing and working, or on both sides).
    const seen = new Map<number, number>();
    for (const d of list) seen.set(d.m.id, (seen.get(d.m.id) ?? 0) + 1);
    for (const [mid, n] of seen) {
      if (n > 1) {
        const m = list.find((d) => d.m.id === mid)!.m;
        out.push({ kind: "double_booked", severity: "error", teamId, matchIds: [mid], message: `${name} appears twice in M${m.number}.` });
      }
    }

    // Rest checks on playing duties only (working right after playing is normal).
    const plays = timed.filter((d) => d.role === "play").map((d) => d.m);
    let streak = 1;
    for (let i = 1; i < plays.length; i++) {
      const prev = plays[i - 1]!;
      const cur = plays[i]!;
      const noBreak = cur.start!.getTime() - prev.end!.getTime() < gap && cur.start!.getTime() >= prev.end!.getTime() - MIN;
      if (!noBreak) {
        streak = 1;
        continue;
      }
      streak++;
      if (prev.courtId !== cur.courtId) {
        out.push({
          kind: "back_to_back_courts",
          severity: "warning",
          teamId,
          matchIds: [prev.id, cur.id],
          message: `${name} goes straight from M${prev.number} to M${cur.number} on a different court.`,
        });
      } else {
        out.push({
          kind: "back_to_back",
          severity: "info",
          teamId,
          matchIds: [prev.id, cur.id],
          message: `${name} plays M${prev.number} and M${cur.number} back to back.`,
        });
      }
      if (streak === 3) {
        out.push({
          kind: "three_in_a_row",
          severity: "warning",
          teamId,
          matchIds: [plays[i - 2]!.id, prev.id, cur.id],
          message: `${name} plays three in a row (M${plays[i - 2]!.number}, M${prev.number}, M${cur.number}).`,
        });
      }
    }
  }

  const rank = { error: 0, warning: 1, info: 2 } as const;
  return out.sort((x, y) => rank[x.severity] - rank[y.severity]);
}

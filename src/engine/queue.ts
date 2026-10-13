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

export type ConflictKind =
  | "double_booked"
  | "back_to_back_courts"
  | "three_in_a_row"
  | "back_to_back"
  | "unassigned"
  | "stage_order";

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

// ---------- whole-tournament estimates with dependencies ----------

export interface PlanItem extends QueueItem {
  courtId: number | null;
  queueOrder: number | null;
  /** Stage order within its division; later stages wait for earlier ones to finish. */
  stageOrder: number;
  /** Matches whose result this match needs (bracket feeders). */
  feeders: number[];
}

/**
 * Estimate every match's start/end across all courts, honoring:
 * - each court's queue order,
 * - bracket feeders (a semifinal can't start before both quarterfinals end),
 * - stage order (bracket/Swiss matches wait for the previous stage's last match).
 * Iterates until stable (dependencies cross courts). Matches without a court get an estimate
 * only from their constraints.
 */
export function estimateSchedule(items: PlanItem[], minutesPerMatch: number, now?: Date): Map<number, Estimate> {
  const byCourt = new Map<number, PlanItem[]>();
  for (const it of items) {
    if (it.courtId === null) continue;
    const list = byCourt.get(it.courtId) ?? [];
    list.push(it);
    byCourt.set(it.courtId, list);
  }
  for (const list of byCourt.values()) list.sort((a, b) => (a.queueOrder ?? 0) - (b.queueOrder ?? 0) || a.id - b.id);

  let est = new Map<number, Estimate>();
  const stageOrders = [...new Set(items.map((i) => i.stageOrder))].sort((a, b) => a - b);

  for (let iter = 0; iter < 12; iter++) {
    // Constraints from the previous pass.
    const stageEnd = new Map<number, number>();
    for (const it of items) {
      const e = est.get(it.id);
      if (e) stageEnd.set(it.stageOrder, Math.max(stageEnd.get(it.stageOrder) ?? 0, e.end.getTime()));
    }
    const derived = (it: PlanItem): Date | null => {
      let t = 0;
      for (const f of it.feeders) {
        const e = est.get(f);
        if (e) t = Math.max(t, e.end.getTime());
      }
      for (const so of stageOrders) {
        if (so >= it.stageOrder) break;
        t = Math.max(t, stageEnd.get(so) ?? 0);
      }
      return t ? new Date(t) : null;
    };

    const next = new Map<number, Estimate>();
    for (const list of byCourt.values()) {
      const q = estimateQueue(
        list.map((it) => {
          const d = derived(it);
          const nb = [it.notBefore, d].filter((x): x is Date => !!x);
          return { ...it, notBefore: nb.length ? new Date(Math.max(...nb.map((x) => x.getTime()))) : null };
        }),
        minutesPerMatch,
        now,
      );
      for (const [id, e] of q) next.set(id, e);
    }
    for (const it of items) {
      if (it.courtId !== null) continue;
      const d = derived(it);
      const startMs = Math.max(it.notBefore?.getTime() ?? 0, d?.getTime() ?? 0, it.stageStart?.getTime() ?? 0);
      if (startMs) next.set(it.id, { start: new Date(startMs), end: new Date(startMs + minutesPerMatch * MIN) });
    }

    const stable =
      next.size === est.size && [...next].every(([id, e]) => est.get(id)?.start.getTime() === e.start.getTime());
    est = next;
    if (stable) break;
  }
  return est;
}

// ---------- stage order on a court ----------

export interface StageOrderItem {
  id: number;
  number: number;
  courtId: number | null;
  queueOrder: number | null;
  stageOrder: number;
  stageName: string;
}

/**
 * Matches queued ahead of matches from an *earlier* stage on the same court — e.g. a Gold bracket
 * match dragged into the middle of pool play. Allowed, but easy to do by accident, so it's a warning.
 * Returns one issue per out-of-place match (the later-stage one), naming the court.
 */
export function findStageOrderIssues(items: StageOrderItem[], courtName: (id: number) => string): Conflict[] {
  const byCourt = new Map<number, StageOrderItem[]>();
  for (const it of items) if (it.courtId !== null) byCourt.set(it.courtId, [...(byCourt.get(it.courtId) ?? []), it]);
  const out: Conflict[] = [];
  for (const [cid, list] of byCourt) {
    list.sort((a, b) => (a.queueOrder ?? 0) - (b.queueOrder ?? 0));
    for (let i = 0; i < list.length; i++) {
      const m = list[i]!;
      const laterEarlier = list.slice(i + 1).filter((x) => x.stageOrder < m.stageOrder);
      if (!laterEarlier.length) continue;
      out.push({
        kind: "stage_order",
        severity: "warning",
        teamId: null,
        matchIds: [m.id],
        message: `M${m.number} (${m.stageName}) is queued before ${laterEarlier.length} ${laterEarlier[0]!.stageName} match${
          laterEarlier.length === 1 ? "" : "es"
        } on ${courtName(cid)}.`,
      });
    }
  }
  return out;
}

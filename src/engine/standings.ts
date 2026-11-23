// Pool / Swiss standings with configurable tiebreakers. Pure functions.
import { matchResult } from "./score";
import { TIEBREAKER_LABELS, type MatchFormat, type SetScore, type TiebreakerKey } from "./types";

export interface StandingsMatch {
  teamAId: number | null;
  teamBId: number | null;
  sets: SetScore[];
  /** Only final matches count. */
  status: "scheduled" | "live" | "final";
  /** This match's own format when it differs from the stage's (e.g. a 1-set Swiss round). */
  matchFormat?: MatchFormat | null;
}

export interface StandingRow {
  teamId: number;
  rank: number;
  played: number;
  wins: number;
  losses: number;
  /** Split matches (fixed-set formats only). */
  splits: number;
  setsWon: number;
  setsLost: number;
  pointsFor: number;
  pointsAgainst: number;
  matchWinPct: number;
  setRatio: number;
  setPct: number;
  pointRatio: number;
  pointDiff: number;
  /** Plain-English explanation of how this team's tie(s) were broken. */
  tieNotes: string[];
  /** Still tied after every tiebreaker — organizer must decide (manual order). */
  unresolved: boolean;
}

const ratio = (w: number, l: number) => (l === 0 ? (w > 0 ? Number.POSITIVE_INFINITY : 0) : w / l);
const pct = (w: number, total: number) => (total === 0 ? 0 : w / total);

function formatValue(key: TiebreakerKey, row: StandingRow): string {
  switch (key) {
    case "matchWinPct":
      return `${row.wins}-${row.losses}${row.splits ? `-${row.splits}` : ""}`;
    case "matchWins":
      return `${row.wins} win${row.wins === 1 ? "" : "s"}`;
    case "setsWon":
      return `${row.setsWon} sets`;
    case "setRatio":
      return Number.isFinite(row.setRatio) ? row.setRatio.toFixed(3) : "undefeated in sets";
    case "setPct":
      return `${(row.setPct * 100).toFixed(1)}%`;
    case "pointRatio":
      return Number.isFinite(row.pointRatio) ? row.pointRatio.toFixed(3) : "∞";
    case "pointDiff":
      return `${row.pointDiff > 0 ? "+" : ""}${row.pointDiff}`;
    case "headToHead":
      return "";
  }
}

function value(key: Exclude<TiebreakerKey, "headToHead">, r: StandingRow): number {
  return key === "matchWins" ? r.wins : r[key];
}

/** Head-to-head between exactly two teams: returns the winner id, or null if it doesn't separate them. */
function headToHead(
  x: number,
  y: number,
  matches: StandingsMatch[],
  format: MatchFormat,
): { winner: number; detail: string } | null {
  let wx = 0;
  let wy = 0;
  let sx = 0;
  let sy = 0;
  let px = 0;
  let py = 0;
  let n = 0;
  for (const m of matches) {
    if (m.status !== "final") continue;
    const ab = m.teamAId === x && m.teamBId === y;
    const ba = m.teamAId === y && m.teamBId === x;
    if (!ab && !ba) continue;
    n++;
    const r = matchResult(m.sets, m.matchFormat ?? format);
    const [xSets, ySets, xPts, yPts] = ab ? [r.setsA, r.setsB, r.pointsA, r.pointsB] : [r.setsB, r.setsA, r.pointsB, r.pointsA];
    sx += xSets;
    sy += ySets;
    px += xPts;
    py += yPts;
    if (r.winner) {
      const xWon = (r.winner === "A") === ab;
      if (xWon) wx++;
      else wy++;
    }
  }
  if (n === 0) return null;
  if (wx !== wy) return { winner: wx > wy ? x : y, detail: `won the head-to-head match${n > 1 ? "es" : ""}` };
  if (sx !== sy) return { winner: sx > sy ? x : y, detail: `won more sets head-to-head (${Math.max(sx, sy)}–${Math.min(sx, sy)})` };
  if (px !== py) return { winner: px > py ? x : y, detail: `scored more points head-to-head (${Math.max(px, py)}–${Math.min(px, py)})` };
  return null;
}

/**
 * Compute standings for a set of teams from their matches.
 *
 * Tiebreak rule: criteria are applied in order to each tied group. When a criterion splits a group,
 * any smaller group that is still tied starts over from the first criterion — so head-to-head
 * applies as soon as a tie is down to two teams, wherever it sits in the order. Head-to-head is
 * skipped for groups of three or more.
 */
export function computeStandings(
  teamIds: number[],
  matches: StandingsMatch[],
  format: MatchFormat,
  tiebreakers: TiebreakerKey[],
  nameOf: (id: number) => string = (id) => `#${id}`,
): StandingRow[] {
  const rows = new Map<number, StandingRow>(
    teamIds.map((id) => [
      id,
      {
        teamId: id,
        rank: 0,
        played: 0,
        wins: 0,
        losses: 0,
        splits: 0,
        setsWon: 0,
        setsLost: 0,
        pointsFor: 0,
        pointsAgainst: 0,
        matchWinPct: 0,
        setRatio: 0,
        setPct: 0,
        pointRatio: 0,
        pointDiff: 0,
        tieNotes: [],
        unresolved: false,
      },
    ]),
  );

  const relevant = matches.filter(
    (m) => m.status === "final" && m.teamAId !== null && m.teamBId !== null && rows.has(m.teamAId) && rows.has(m.teamBId),
  );
  for (const m of relevant) {
    const r = matchResult(m.sets, m.matchFormat ?? format);
    const a = rows.get(m.teamAId!)!;
    const b = rows.get(m.teamBId!)!;
    a.played++;
    b.played++;
    a.setsWon += r.setsA;
    a.setsLost += r.setsB;
    b.setsWon += r.setsB;
    b.setsLost += r.setsA;
    a.pointsFor += r.pointsA;
    a.pointsAgainst += r.pointsB;
    b.pointsFor += r.pointsB;
    b.pointsAgainst += r.pointsA;
    if (r.winner === "A") {
      a.wins++;
      b.losses++;
    } else if (r.winner === "B") {
      b.wins++;
      a.losses++;
    } else {
      a.splits++;
      b.splits++;
    }
  }
  for (const r of rows.values()) {
    r.matchWinPct = pct(r.wins + r.splits / 2, r.played);
    r.setRatio = ratio(r.setsWon, r.setsLost);
    r.setPct = pct(r.setsWon, r.setsWon + r.setsLost);
    r.pointRatio = ratio(r.pointsFor, r.pointsAgainst);
    r.pointDiff = r.pointsFor - r.pointsAgainst;
  }

  const criteria = tiebreakers.length ? tiebreakers : (["matchWinPct"] as TiebreakerKey[]);
  const unresolvedGroup = new Map<number, string>();

  const rank = (group: number[], tiedOn: TiebreakerKey[]): number[] => {
    if (group.length <= 1) return group;
    for (const key of criteria) {
      if (key === "headToHead") {
        if (group.length !== 2) continue;
        const [x, y] = group as [number, number];
        const h = headToHead(x, y, relevant, format);
        if (!h) continue;
        const loser = h.winner === x ? y : x;
        if (tiedOn.length) {
          rows.get(h.winner)!.tieNotes.push(`Tied with ${nameOf(loser)} on ${describe(tiedOn)}; ${h.detail}.`);
          rows.get(loser)!.tieNotes.push(`Tied with ${nameOf(h.winner)} on ${describe(tiedOn)}; lost head-to-head.`);
        }
        return [h.winner, loser];
      }
      const buckets = new Map<number, number[]>();
      for (const id of group) {
        const v = value(key, rows.get(id)!);
        buckets.set(v, [...(buckets.get(v) ?? []), id]);
      }
      if (buckets.size === 1) {
        if (!tiedOn.includes(key)) tiedOn = [...tiedOn, key];
        continue;
      }
      // This criterion separates (part of) the group.
      if (tiedOn.length) {
        for (const id of group) {
          const others = group.filter((o) => o !== id).map(nameOf).join(", ");
          rows
            .get(id)!
            .tieNotes.push(
              `Tied with ${others} on ${describe(tiedOn)}; separated by ${TIEBREAKER_LABELS[key].toLowerCase()} (${formatValue(key, rows.get(id)!)}).`,
            );
        }
      }
      const ordered = [...buckets.entries()].sort((p, q) => q[0] - p[0]).map(([, ids]) => ids);
      return ordered.flatMap((ids) => (ids.length === group.length ? ids : rank(ids, [])));
    }
    // Nothing separated them.
    const tag = [...group].sort((p, q) => p - q).join(",");
    for (const id of group) {
      unresolvedGroup.set(id, tag);
      const r = rows.get(id)!;
      r.unresolved = true;
      const others = group.filter((o) => o !== id).map(nameOf).join(", ");
      r.tieNotes.push(`Still tied with ${others} after every tiebreaker — organizer decides.`);
    }
    return group;
  };

  // Top-level: everyone starts as one "tied" group so the first criterion orders the table
  // without generating tie notes for teams that were never actually tied.
  const ordered = rankTop(teamIds, criteria, rows, rank);

  // Unresolved ties share a rank; everyone else gets their position.
  let lastTag: string | undefined;
  let lastRank = 0;
  ordered.forEach((id, i) => {
    const r = rows.get(id)!;
    const tag = unresolvedGroup.get(id);
    r.rank = tag !== undefined && tag === lastTag ? lastRank : i + 1;
    lastTag = tag;
    lastRank = r.rank;
  });
  return ordered.map((id) => rows.get(id)!);
}

function describe(keys: TiebreakerKey[]): string {
  return keys.map((k) => TIEBREAKER_LABELS[k].toLowerCase()).join(", ");
}

/** Order everyone by the first criterion; only genuinely tied groups go through tie-breaking (with notes). */
function rankTop(
  teamIds: number[],
  criteria: TiebreakerKey[],
  rows: Map<number, StandingRow>,
  rank: (group: number[], tiedOn: TiebreakerKey[]) => number[],
): number[] {
  const first = criteria.find((k) => k !== "headToHead");
  if (!first) return rank(teamIds, []);
  const buckets = new Map<number, number[]>();
  for (const id of teamIds) {
    const v = value(first, rows.get(id)!);
    buckets.set(v, [...(buckets.get(v) ?? []), id]);
  }
  return [...buckets.entries()]
    .sort((p, q) => q[0] - p[0])
    .flatMap(([, ids]) => (ids.length === 1 ? ids : rank(ids, [first])));
}

/** Apply an organizer's manual order (team ids, best first) on top of computed standings. */
export function applyOverride(rows: StandingRow[], order: number[] | null | undefined): StandingRow[] {
  if (!order?.length) return rows;
  const byId = new Map(rows.map((r) => [r.teamId, r]));
  const listed = order.filter((id) => byId.has(id));
  const rest = rows.filter((r) => !listed.includes(r.teamId)).map((r) => r.teamId);
  return [...listed, ...rest].map((id, i) => ({
    ...byId.get(id)!,
    rank: i + 1,
    unresolved: false,
    tieNotes: [...byId.get(id)!.tieNotes.filter((n) => !n.startsWith("Still tied")), "Order set by organizer."],
  }));
}

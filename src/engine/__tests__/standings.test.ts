import { describe, it, expect } from "vitest";
import { applyOverride, computeStandings, type StandingsMatch } from "../standings";
import { DEFAULT_BEST_OF_3, DEFAULT_POOL_FORMAT, defaultTiebreakers, type MatchFormat } from "../types";

const ONE_SET: MatchFormat = { mode: "best_of", sets: 1, targets: [25], winBy: 2 };
const names: Record<number, string> = { 1: "A", 2: "B", 3: "C", 4: "D" };
const nameOf = (id: number) => names[id] ?? `#${id}`;

/** One-set match helper: m(1, 2, 25, 20) = team 1 beat team 2 25–20. */
const m = (a: number, b: number, sa: number, sb: number, status: StandingsMatch["status"] = "final"): StandingsMatch => ({
  teamAId: a,
  teamBId: b,
  sets: [{ a: sa, b: sb }],
  status,
});
const order = (rows: { teamId: number }[]) => rows.map((r) => r.teamId);

describe("computeStandings", () => {
  it("ranks by match record with no tie notes when nobody is tied", () => {
    const rows = computeStandings(
      [1, 2, 3, 4],
      [m(1, 2, 25, 20), m(1, 3, 25, 20), m(1, 4, 25, 20), m(2, 3, 25, 20), m(2, 4, 25, 20), m(3, 4, 25, 20)],
      ONE_SET,
      defaultTiebreakers(ONE_SET),
      nameOf,
    );
    expect(order(rows)).toEqual([1, 2, 3, 4]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
    expect(rows[0]).toMatchObject({ wins: 3, losses: 0, played: 3, pointsFor: 75, pointsAgainst: 60, pointDiff: 15 });
    expect(rows.every((r) => r.tieNotes.length === 0)).toBe(true);
  });

  it("ignores matches that aren't final", () => {
    const rows = computeStandings([1, 2], [m(1, 2, 25, 20, "live")], ONE_SET, ["matchWinPct"]);
    expect(rows.every((r) => r.played === 0)).toBe(true);
  });

  it("breaks a two-way tie by set ratio and explains it", () => {
    // Best of 3. A and B both go 2-1 but A drops fewer sets.
    const bo3 = (a: number, b: number, sets: [number, number][]): StandingsMatch => ({
      teamAId: a,
      teamBId: b,
      sets: sets.map(([x, y]) => ({ a: x, b: y })),
      status: "final",
    });
    const rows = computeStandings(
      [1, 2, 3],
      [
        bo3(1, 2, [[25, 20], [25, 20]]), // A beats B 2-0
        bo3(2, 3, [[25, 20], [25, 20]]), // B beats C 2-0
        bo3(3, 1, [[25, 20], [20, 25], [15, 10]]), // C beats A 2-1
      ],
      DEFAULT_BEST_OF_3,
      defaultTiebreakers(DEFAULT_BEST_OF_3),
      nameOf,
    );
    // Everyone 1-1. Set ratios: A 3/2=1.5, B 2/2=1, C 2/3... C: 2-1 vs A + 0-2 vs B = 2/3.
    expect(order(rows)).toEqual([1, 2, 3]);
    expect(rows[0]!.tieNotes[0]).toMatch(/Tied with B, C on match win %; separated by set ratio/);
  });

  it("uses head-to-head when two teams are tied on everything else", () => {
    // A and B are both 2-1 with identical points; A beat B.
    const rows = computeStandings(
      [1, 2, 3, 4],
      [m(1, 2, 25, 20), m(3, 1, 25, 20), m(1, 4, 25, 20), m(2, 3, 25, 20), m(2, 4, 25, 20), m(4, 3, 25, 20)],
      ONE_SET,
      defaultTiebreakers(ONE_SET),
      nameOf,
    );
    expect(order(rows).slice(0, 2)).toEqual([1, 2]);
    expect(rows[0]!.tieNotes[0]).toContain("won the head-to-head");
    expect(rows[1]!.tieNotes[0]).toContain("lost head-to-head");
  });

  it("skips head-to-head for a 3-way tie, then applies it once the tie is down to two", () => {
    // A, B, C all 2-1 (circular) and all beat D. Point diff: A +18, B +10, C +10. B beat C.
    const rows = computeStandings(
      [1, 2, 3, 4],
      [m(1, 2, 25, 20), m(2, 3, 25, 20), m(3, 1, 25, 23), m(1, 4, 25, 10), m(2, 4, 25, 15), m(3, 4, 25, 12)],
      ONE_SET,
      ["matchWinPct", "headToHead", "pointDiff"],
      nameOf,
    );
    expect(order(rows)).toEqual([1, 2, 3, 4]);
    expect(rows[0]!.tieNotes[0]).toContain("separated by point differential (+18)");
    expect(rows[1]!.tieNotes.at(-1)).toContain("won the head-to-head");
  });

  it("marks a fully circular tie as unresolved with a shared rank", () => {
    const rows = computeStandings(
      [1, 2, 3],
      [m(1, 2, 25, 20), m(2, 3, 25, 20), m(3, 1, 25, 20)],
      ONE_SET,
      defaultTiebreakers(ONE_SET),
      nameOf,
    );
    expect(rows.every((r) => r.unresolved)).toBe(true);
    expect(rows.map((r) => r.rank)).toEqual([1, 1, 1]);
    expect(rows[0]!.tieNotes.at(-1)).toContain("organizer decides");
  });

  it("two-set pool play: splits count as half a win and point differential decides", () => {
    const two = (a: number, b: number, s1: [number, number], s2: [number, number]): StandingsMatch => ({
      teamAId: a,
      teamBId: b,
      sets: [{ a: s1[0], b: s1[1] }, { a: s2[0], b: s2[1] }],
      status: "final",
    });
    const rows = computeStandings(
      [1, 2, 3],
      [
        two(1, 2, [25, 15], [20, 25]), // split, A +5
        two(1, 3, [25, 20], [25, 20]), // A sweeps
        two(2, 3, [25, 20], [22, 25]), // split, B +2
      ],
      DEFAULT_POOL_FORMAT,
      defaultTiebreakers(DEFAULT_POOL_FORMAT),
      nameOf,
    );
    expect(rows[0]).toMatchObject({ teamId: 1, wins: 1, splits: 1, losses: 0, setsWon: 3 });
    // B: 2 sets won, C: 1 set won.
    expect(order(rows)).toEqual([1, 2, 3]);
    expect(rows[0]!.matchWinPct).toBe(0.75);
  });

  it("handles uneven pools (3 teams, partial results)", () => {
    const rows = computeStandings([1, 2, 3], [m(1, 2, 25, 18)], ONE_SET, ["matchWinPct", "pointDiff"], nameOf);
    expect(rows.map((r) => [r.teamId, r.played])).toEqual([
      [1, 1],
      [3, 0],
      [2, 1],
    ]);
  });

  it("recomputes cleanly after a score correction flips a result", () => {
    const before = [m(1, 2, 25, 20), m(2, 3, 25, 20), m(1, 3, 25, 20)];
    expect(order(computeStandings([1, 2, 3], before, ONE_SET, ["matchWinPct"]))).toEqual([1, 2, 3]);
    const corrected = [m(1, 2, 20, 25), m(2, 3, 25, 20), m(1, 3, 25, 20)];
    expect(order(computeStandings([1, 2, 3], corrected, ONE_SET, ["matchWinPct"]))).toEqual([2, 1, 3]);
  });
});

describe("applyOverride", () => {
  it("puts listed teams first, renumbers, and clears unresolved", () => {
    const rows = computeStandings([1, 2, 3], [m(1, 2, 25, 20), m(2, 3, 25, 20), m(3, 1, 25, 20)], ONE_SET, ["matchWinPct"], nameOf);
    const out = applyOverride(rows, [3, 1]);
    expect(out.map((r) => [r.teamId, r.rank, r.unresolved])).toEqual([
      [3, 1, false],
      [1, 2, false],
      [2, 3, false],
    ]);
    expect(out[0]!.tieNotes.at(-1)).toBe("Order set by organizer.");
  });
});

import { describe, expect, it } from "vitest";
import { homeIsA, inferSets, toTeamSets, withSide, type ConsoleScore } from "../setInference";
import type { MatchFormat } from "../types";

const BO3: MatchFormat = { mode: "best_of", sets: 3, targets: [25, 25, 15], winBy: 2 };
const TWO: MatchFormat = { mode: "fixed_sets", sets: 2, targets: [25, 25], winBy: 2 };

/** Point-by-point rally from a to b for one side at a time, like a console would report. */
function play(from: [number, number], to: [number, number], extra: Partial<ConsoleScore> = {}): ConsoleScore[] {
  const out: ConsoleScore[] = [];
  let [h, a] = from;
  while (h < to[0] || a < to[1]) {
    if (h < to[0] && (a >= to[1] || (h + a) % 2 === 0)) h++;
    else a++;
    out.push({ home: h, away: a, ...extra });
  }
  return out;
}

describe("inferSets", () => {
  it("starts sets at 4-4 (tapped up from 0-0) but the deciding set at 0-0", () => {
    const F: MatchFormat = { ...BO3, startAt: 4 };
    const s = [
      ...play([0, 0], [4, 4]),
      ...play([4, 4], [25, 20]),
      { home: 0, away: 0 },
      ...play([0, 0], [4, 4]),
      ...play([4, 4], [21, 25]),
      { home: 0, away: 0 },
      ...play([0, 0], [15, 9]),
    ];
    const d = inferSets(s, F);
    expect(d.sets).toEqual([
      { home: 25, away: 20 },
      { home: 21, away: 25 },
      { home: 15, away: 9 },
    ]);
    expect(d.over).toBe(true);
    expect(d.issues).toEqual([]);
  });

  it("reads a clean best-of-3 with resets and SET +1", () => {
    const s = [...play([0, 0], [25, 20], { set: 1 }), { home: 0, away: 0, set: 2 }, ...play([0, 0], [22, 25], { set: 2 }), { home: 0, away: 0, set: 3 }, ...play([0, 0], [15, 11], { set: 3 })];
    const d = inferSets(s, BO3);
    expect(d.sets).toEqual([
      { home: 25, away: 20 },
      { home: 22, away: 25 },
      { home: 15, away: 11 },
    ]);
    expect(d.over).toBe(true);
    expect(d.winner).toBe("home");
    expect(d.issues).toEqual([]);
  });

  it("keeps going through deuce and ends on the 2-point lead", () => {
    const d = inferSets([...play([0, 0], [24, 24]), { home: 25, away: 24 }, { home: 25, away: 25 }, { home: 27, away: 25 }], BO3);
    expect(d.sets).toEqual([{ home: 27, away: 25 }]);
    expect(d.over).toBe(false);
  });

  it("treats a point taken back as a correction, not a set end", () => {
    const d = inferSets([...play([0, 0], [25, 23]), { home: 24, away: 23 }, { home: 24, away: 24 }], BO3);
    expect(d.sets).toEqual([]);
    expect(d.current).toEqual({ home: 24, away: 24 });
  });

  it("counts the next set from where it was when the console isn't reset", () => {
    const d = inferSets([...play([0, 0], [25, 18]), ...play([25, 18], [30, 21])], BO3);
    expect(d.sets).toEqual([{ home: 25, away: 18 }]);
    expect(d.current).toEqual({ home: 5, away: 3 });
    expect(d.issues.map((i) => i.kind)).toContain("not_reset");
  });

  it("flags a reset without SET +1 once the next set is under way", () => {
    const s = [...play([0, 0], [25, 20], { set: 1, hs: 0, as: 0 }), { home: 0, away: 0, set: 1, hs: 0, as: 0 }, ...play([0, 0], [2, 2], { set: 1, hs: 0, as: 0 })];
    const d = inferSets(s, BO3);
    expect(d.setNo).toBe(2);
    expect(d.issues.map((i) => i.kind)).toEqual(["set_number", "sets_won"]);
  });

  it("flags a reset in the middle of a set", () => {
    const d = inferSets([...play([0, 0], [12, 10]), { home: 0, away: 0 }, ...play([0, 0], [3, 1])], BO3);
    expect(d.issues.map((i) => i.kind)).toEqual(["midset_reset"]);
    expect(d.sets).toEqual([]);
  });

  it("ends a 2-set pool match after two sets, even split", () => {
    const d = inferSets([...play([0, 0], [25, 21]), { home: 0, away: 0 }, ...play([0, 0], [19, 25])], TWO);
    expect(d.over).toBe(true);
    expect(d.winner).toBeNull();
  });

  it("finds where the next match starts after a reset", () => {
    const first = [...play([0, 0], [25, 10]), { home: 0, away: 0 }, ...play([0, 0], [25, 12])];
    const d = inferSets([...first, { home: 0, away: 0 }, { home: 1, away: 0 }, { home: 1, away: 1 }], BO3);
    expect(d.over).toBe(true);
    expect(d.nextMatchFrom).toBe(first.length);
  });

  it("keeps the next match's first points with it when sets start at 4-4", () => {
    const fmt: MatchFormat = { ...TWO, startAt: 4 };
    const first = [...play([4, 4], [25, 20]), { home: 4, away: 4 }, ...play([4, 4], [25, 21])];
    const d = inferSets([...first, { home: 4, away: 4 }, { home: 5, away: 4 }], fmt);
    expect(d.over).toBe(true);
    expect(d.nextMatchFrom).toBe(first.length);
  });

  it("un-ends the match when the winning point is taken back", () => {
    const d = inferSets([...play([0, 0], [25, 10]), { home: 0, away: 0 }, ...play([0, 0], [25, 12]), { home: 24, away: 12 }], BO3);
    expect(d.over).toBe(false);
    expect(d.current).toEqual({ home: 24, away: 12 });
  });

  it("uses the cap", () => {
    const d = inferSets([...play([0, 0], [28, 28]), { home: 29, away: 28 }], { ...BO3, cap: 29 });
    expect(d.sets).toEqual([{ home: 29, away: 28 }]);
  });

  it("maps HOME/GUEST to team A/B per set; a set without its own sides keeps the previous set's", () => {
    const sets = [
      { home: 25, away: 20 },
      { home: 18, away: 25 },
      { home: 15, away: 9 },
    ];
    expect(toTeamSets(sets, [])).toEqual([{ a: 25, b: 20 }, { a: 18, b: 25 }, { a: 15, b: 9 }]);
    // Teams changed ends after set 1: HOME is team B in sets 2 and 3.
    expect(toTeamSets(sets, [true, false])).toEqual([{ a: 25, b: 20 }, { a: 25, b: 18 }, { a: 9, b: 15 }]);
    expect(withSide([], 2, false)).toEqual([true, true, false]);
    expect(homeIsA([true, false], 5)).toBe(false);
  });
});

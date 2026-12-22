import { describe, it, expect } from "vitest";
import { matchResult, setStart, validateSets } from "../score";
import { DEFAULT_BEST_OF_3, DEFAULT_POOL_FORMAT } from "../types";

describe("matchResult", () => {
  it("best of 3 clinches at two sets", () => {
    const r = matchResult([{ a: 25, b: 20 }, { a: 22, b: 25 }, { a: 15, b: 12 }], DEFAULT_BEST_OF_3);
    expect(r).toMatchObject({ setsA: 2, setsB: 1, winner: "A", complete: true, pointsA: 62, pointsB: 57 });
  });

  it("best of 3 after one set is incomplete", () => {
    expect(matchResult([{ a: 25, b: 20 }], DEFAULT_BEST_OF_3)).toMatchObject({ winner: null, complete: false });
  });

  it("two-set format allows a split with no winner", () => {
    const r = matchResult([{ a: 25, b: 20 }, { a: 18, b: 25 }], DEFAULT_POOL_FORMAT);
    expect(r).toMatchObject({ setsA: 1, setsB: 1, winner: null, complete: true });
  });

  it("two-set format sweep has a winner", () => {
    expect(matchResult([{ a: 25, b: 20 }, { a: 25, b: 23 }], DEFAULT_POOL_FORMAT).winner).toBe("A");
  });
});

describe("validateSets", () => {
  it("accepts normal and extended sets", () => {
    expect(validateSets([{ a: 25, b: 23 }, { a: 28, b: 26 }], DEFAULT_POOL_FORMAT)).toEqual({ errors: [], warnings: [] });
    expect(validateSets([{ a: 25, b: 20 }, { a: 20, b: 25 }, { a: 15, b: 13 }], DEFAULT_BEST_OF_3).errors).toEqual([]);
  });

  it("errors on tied sets and impossible values", () => {
    expect(validateSets([{ a: 20, b: 20 }], DEFAULT_POOL_FORMAT).errors).toHaveLength(1);
    expect(validateSets([{ a: -1, b: 25 }], DEFAULT_POOL_FORMAT).errors).toHaveLength(1);
  });

  it("warns (doesn't block) on short sets, 1-point wins, and odd extended margins", () => {
    expect(validateSets([{ a: 21, b: 18 }], DEFAULT_POOL_FORMAT).warnings[0]).toContain("below 25");
    expect(validateSets([{ a: 25, b: 24 }], DEFAULT_POOL_FORMAT).warnings[0]).toContain("won by 2");
    expect(validateSets([{ a: 30, b: 26 }], DEFAULT_POOL_FORMAT).warnings[0]).toContain("margin");
  });

  it("errors on too many sets and sets after the match was decided", () => {
    expect(validateSets([{ a: 25, b: 1 }, { a: 25, b: 1 }, { a: 25, b: 1 }], DEFAULT_POOL_FORMAT).errors).toHaveLength(1);
    expect(
      validateSets([{ a: 25, b: 1 }, { a: 25, b: 1 }, { a: 15, b: 1 }], DEFAULT_BEST_OF_3).errors[0],
    ).toContain("already decided");
  });

  it("uses the deciding-set target (15) for set 3", () => {
    expect(validateSets([{ a: 20, b: 25 }, { a: 25, b: 20 }, { a: 15, b: 10 }], DEFAULT_BEST_OF_3).warnings).toEqual([]);
  });
});

describe("setStart", () => {
  const bo3 = { mode: "best_of" as const, sets: 3, targets: [25, 25, 15], winBy: 2, startAt: 4 };
  it("starts every set at the format's start except a best-of-3's deciding set", () => {
    expect([0, 1, 2].map((i) => setStart(bo3, i))).toEqual([4, 4, 0]);
    expect(setStart({ ...bo3, startDecider: true }, 2)).toBe(4);
    expect(setStart({ mode: "best_of", sets: 1, targets: [25], winBy: 2, startAt: 4 }, 0)).toBe(4);
    expect(setStart({ mode: "fixed_sets", sets: 2, targets: [25, 25], winBy: 2 }, 1)).toBe(0);
  });
  it("doesn't warn about a deciding set below 4", () => {
    expect(validateSets([{ a: 25, b: 20 }, { a: 20, b: 25 }, { a: 15, b: 3 }], bo3).warnings).toEqual([]);
    expect(validateSets([{ a: 25, b: 3 }], bo3).warnings.length).toBe(1);
  });
});

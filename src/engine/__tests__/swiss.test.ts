import { describe, it, expect } from "vitest";
import { swissPairings } from "../swiss";

describe("swissPairings", () => {
  it("pairs neighbors in the ranking", () => {
    expect(swissPairings([1, 2, 3, 4, 5, 6], [])).toEqual({ pairs: [[1, 2], [3, 4], [5, 6]], bye: null, rematches: 0 });
  });

  it("avoids rematches by taking the next opponent down", () => {
    const r = swissPairings([1, 2, 3, 4], [[1, 2]]);
    expect(r.pairs).toEqual([[1, 3], [2, 4]]);
    expect(r.rematches).toBe(0);
  });

  it("backtracks when the greedy choice strands the bottom", () => {
    // 1 can't play 2; 3 and 4 already played each other, so 1-3 would force 2-4... which is fine,
    // but block 2-4 too so only 1-4 / 2-3 works.
    const r = swissPairings([1, 2, 3, 4], [[1, 2], [3, 4], [2, 4]]);
    expect(r.pairs).toEqual([[1, 4], [2, 3]]);
  });

  it("gives the bye to the lowest-ranked team that hasn't had one", () => {
    expect(swissPairings([1, 2, 3, 4, 5], [], [5]).bye).toBe(4);
  });

  it("falls back to a rematch when nothing else works and reports it", () => {
    const r = swissPairings([1, 2], [[1, 2]]);
    expect(r).toEqual({ pairs: [[1, 2]], bye: null, rematches: 1 });
  });

  it("produces a valid round for 24 teams quickly", () => {
    const teams = Array.from({ length: 24 }, (_, i) => i + 1);
    const played: [number, number][] = [];
    for (let i = 0; i < 24; i += 2) played.push([i + 1, i + 2]);
    const r = swissPairings(teams, played);
    expect(r.pairs.flat().sort((a, b) => a - b)).toEqual(teams);
    expect(r.rematches).toBe(0);
  });
});

import { describe, it, expect } from "vitest";
import {
  allPairs,
  assignPoolsToCourts,
  circleRounds,
  orderPoolMatches,
  partialPairs,
  planPoolStage,
} from "../schedule";

const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

function backToBacks(order: { a: number; b: number }[]) {
  let n = 0;
  for (let i = 1; i < order.length; i++) {
    const p = order[i - 1]!;
    const c = order[i]!;
    if ([c.a, c.b].some((t) => t === p.a || t === p.b)) n++;
  }
  return n;
}

describe("allPairs / circleRounds", () => {
  it("full round robin has n(n-1)/2 unique pairs", () => {
    for (const n of [3, 4, 5, 6]) {
      const teams = Array.from({ length: n }, (_, i) => i);
      const pairs = allPairs(teams);
      expect(pairs).toHaveLength((n * (n - 1)) / 2);
      expect(new Set(pairs.map(([a, b]) => key(a, b))).size).toBe(pairs.length);
    }
  });

  it("circle rounds cover every pair once and nobody plays twice per round", () => {
    for (const n of [4, 5, 6, 7]) {
      const teams = Array.from({ length: n }, (_, i) => i);
      const rounds = circleRounds(teams);
      const seen = new Set<string>();
      for (const r of rounds) {
        const inRound = r.flat();
        expect(new Set(inRound).size).toBe(inRound.length);
        r.forEach(([a, b]) => seen.add(key(a, b)));
      }
      expect(seen.size).toBe((n * (n - 1)) / 2);
    }
  });

  it("partial round robin gives every team k matches when n is even", () => {
    const teams = [1, 2, 3, 4, 5, 6];
    const pairs = partialPairs(teams, 3);
    const counts = new Map<number, number>();
    pairs.flat().forEach((t) => counts.set(t, (counts.get(t) ?? 0) + 1));
    expect([...counts.values()]).toEqual([3, 3, 3, 3, 3, 3]);
  });
});

describe("orderPoolMatches", () => {
  it("plays every pair exactly once, in some order", () => {
    const order = orderPoolMatches([1, 2, 3, 4]);
    expect(order.map((m) => key(m.a, m.b)).sort()).toEqual(allPairs([1, 2, 3, 4]).map(([a, b]) => key(a, b)).sort());
  });

  it("4-team pool has only the 2 unavoidable back-to-backs", () => {
    expect(backToBacks(orderPoolMatches([1, 2, 3, 4]))).toBe(2);
  });

  it("5- and 6-team pools have no back-to-backs", () => {
    expect(backToBacks(orderPoolMatches([1, 2, 3, 4, 5]))).toBe(0);
    expect(backToBacks(orderPoolMatches([1, 2, 3, 4, 5, 6]))).toBe(0);
  });

  it("work team never plays in the match it works, and duty is spread evenly", () => {
    for (const n of [3, 4, 5, 6]) {
      const teams = Array.from({ length: n }, (_, i) => i + 1);
      const order = orderPoolMatches(teams);
      const work = new Map<number, number>();
      for (const m of order) {
        expect(m.work).not.toBeNull();
        expect([m.a, m.b]).not.toContain(m.work);
        work.set(m.work!, (work.get(m.work!) ?? 0) + 1);
      }
      const counts = teams.map((t) => work.get(t) ?? 0);
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    }
  });

  it("2-team pool has no work team available", () => {
    expect(orderPoolMatches([1, 2])).toEqual([{ a: 1, b: 2, work: null }]);
  });
});

describe("standard orders", () => {
  it("4-team pool follows the USAV order with the top two seeds last", () => {
    expect(orderPoolMatches([1, 2, 3, 4]).map((m) => `${m.a}v${m.b}`)).toEqual(["1v3", "2v4", "1v4", "2v3", "3v4", "1v2"]);
  });
  it("planPoolStage uses the standard order for full round robins", () => {
    const plan = planPoolStage([{ poolId: 1, teams: [1, 2, 3, 4] }], 1, { roundRobin: "full" });
    expect(plan.map((m) => `${m.a}v${m.b}`)).toEqual(["1v3", "2v4", "1v4", "2v3", "3v4", "1v2"]);
  });
});

describe("assignPoolsToCourts", () => {
  it("one pool per court when there are enough courts", () => {
    const pools = ["A", "B", "C"].map((p) => ({ pool: p, matchCount: 6 }));
    expect(assignPoolsToCourts(pools, 4)).toEqual([["A"], ["B"], ["C"], []]);
  });

  it("stacks extra pools onto the least-loaded courts", () => {
    const pools = [
      { pool: "A", matchCount: 6 },
      { pool: "B", matchCount: 6 },
      { pool: "C", matchCount: 3 },
      { pool: "D", matchCount: 3 },
    ];
    expect(assignPoolsToCourts(pools, 3)).toEqual([["A"], ["B"], ["C", "D"]]);
  });
});

describe("planPoolStage", () => {
  it("numbers matches in time order across courts and keeps queues contiguous", () => {
    const plan = planPoolStage(
      [
        { poolId: 1, teams: [1, 2, 3, 4] },
        { poolId: 2, teams: [5, 6, 7] },
      ],
      2,
      { roundRobin: "full" },
    );
    expect(plan).toHaveLength(9);
    expect(plan.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // First two numbers are the first match on each court.
    expect(plan.slice(0, 2).map((s) => [s.courtIndex, s.queueOrder])).toEqual([
      [0, 0],
      [1, 0],
    ]);
    for (const c of [0, 1]) {
      const q = plan.filter((s) => s.courtIndex === c).map((s) => s.queueOrder).sort((a, b) => a - b);
      expect(q).toEqual(q.map((_, i) => i));
    }
  });
});

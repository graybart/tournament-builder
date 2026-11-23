import { describe, expect, it } from "vitest";
import { alternateWaves, foldPairs, randomDraw, recordGroups, rng, separateFinalOpponent, tierOrder } from "../swissDraw";
import { firstRoundPairs, guardLines } from "../guard";
import { validateSets } from "../score";
import type { StandingRow } from "../standings";

const row = (teamId: number, wins: number, losses: number, pointDiff: number, setPct: number): StandingRow =>
  ({ teamId, wins, losses, pointDiff, setPct, rank: 0 }) as unknown as StandingRow;

describe("record-group Swiss", () => {
  it("folds 16 seeds and splits waves alternately", () => {
    const pairs = foldPairs(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(pairs[0]).toEqual([1, 9]);
    const [a, b] = alternateWaves(pairs, 2);
    expect(a).toEqual([[1, 9], [3, 11], [5, 13], [7, 15]]);
    expect(b).toEqual([[2, 10], [4, 12], [6, 14], [8, 16]]);
  });

  it("groups by record, fewest wins first, skipping eliminated teams", () => {
    const recs = [
      ...[1, 2, 3, 4].map((t) => ({ teamId: t, wins: 2, losses: 0 })),
      ...[5, 6, 7, 8, 9, 10, 11, 12].map((t) => ({ teamId: t, wins: 1, losses: 1 })),
      ...[13, 14, 15, 16].map((t) => ({ teamId: t, wins: 0, losses: 2 })),
    ];
    const { groups, bye } = recordGroups(recs, 2);
    expect(groups.map((g) => `${g.wins}-${g.losses}`)).toEqual(["1-1", "2-0"]);
    expect(bye).toBeNull();
  });

  it("draws without rematches when possible", () => {
    const played: [number, number][] = [[1, 2], [3, 4], [5, 6], [7, 8], [1, 3]];
    for (let s = 0; s < 20; s++) {
      const d = randomDraw([1, 2, 3, 4, 5, 6, 7, 8], played, rng(s));
      expect(d.rematches).toBe(0);
      expect(d.pairs.flat().sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    }
  });

  it("orders by tier, then point diff, then set %", () => {
    const out = tierOrder([
      { row: row(1, 2, 1, 22, 0.6), topGroupLastRound: false },
      { row: row(2, 2, 1, 16, 0.667), topGroupLastRound: false },
      { row: row(3, 2, 1, 1, 0.5), topGroupLastRound: true },
      { row: row(4, 3, 0, 5, 1), topGroupLastRound: true },
    ]);
    expect(out.map((x) => x.teamId)).toEqual([4, 3, 1, 2]);
  });

  it("swaps 3 and 4 when seed 1's last opponent is 4th", () => {
    expect(separateFinalOpponent([10, 20, 30, 40, 50], (t) => (t === 10 ? 40 : null)).order).toEqual([10, 20, 40, 30, 50]);
    expect(separateFinalOpponent([10, 20, 30, 40], (t) => (t === 10 ? 20 : null)).swapped).toBe(false);
  });
});

describe("rematch guard", () => {
  const pairs = firstRoundPairs([1, 8, 4, 5, 3, 6, 2, 7]);
  it("leaves the default alone without conflicts", () => {
    const g = guardLines([1, 2, 3, 4, 5, 6, 7, 8], pairs, [5, 6, 7, 8], () => false);
    expect(g.moved).toBe(0);
  });
  it("moves as few lines as needed (Bronze rule)", () => {
    // Pools: X = 1, 2, 5 ; Y = 3, 4, 6. Line 8 (team 8) is Swiss. 1v8 fine, 4v5 fine, 3v6 clash (both Y).
    const pool = new Map([[1, "X"], [2, "X"], [5, "X"], [3, "Y"], [4, "Y"], [6, "Y"]]);
    const clash = (a: number, b: number) => pool.has(a) && pool.get(a) === pool.get(b);
    const g = guardLines([1, 2, 3, 4, 5, 6, 7, 8], pairs, [5, 6, 7, 8], clash);
    expect(g.conflicts).toBe(0);
    expect(g.moved).toBe(2);
  });
});

describe("start-at and cap scoring", () => {
  const f = { mode: "best_of" as const, sets: 3, targets: [25, 25, 15], winBy: 2, startAt: 4, cap: 29 };
  it("accepts a capped set won by one", () => expect(validateSets([{ a: 29, b: 28 }], f).warnings).toEqual([]));
  it("warns past the cap", () => expect(validateSets([{ a: 31, b: 29 }], f).warnings.length).toBe(1));
  it("warns below the start score", () => expect(validateSets([{ a: 25, b: 2 }], f).warnings.length).toBe(1));
});

describe("waves and record groups", () => {
  it("fills waves fewest wins first unless a wave names its group", async () => {
    const { waveOfGroups } = await import("../swissDraw");
    const groups = [
      { wins: 0, losses: 1 },
      { wins: 1, losses: 0 },
    ];
    expect(waveOfGroups([{}, {}], groups)).toEqual([0, 1]);
    expect(waveOfGroups([{ group: { wins: 1, losses: 0 } }, {}], groups)).toEqual([1, 0]);
    expect(waveOfGroups([{}], groups)).toEqual([0, 0]);
  });
});

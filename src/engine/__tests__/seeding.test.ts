import { describe, it, expect } from "vitest";
import { bracketEntrantCount, ordinal, seedFromPools, seedFromRanking, type PoolResult } from "../seeding";
import type { StandingRow } from "../standings";

const row = (teamId: number, rank: number, s: Partial<StandingRow> = {}): StandingRow => ({
  teamId,
  rank,
  played: 3,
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
  pointRatio: 1,
  pointDiff: 0,
  tieNotes: [],
  unresolved: false,
  ...s,
});

describe("ordinal", () => {
  it("formats", () => expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]));
});

describe("seedFromPools", () => {
  // Pool A has 4 teams, Pool B has 3 (uneven). B's winner went 2-0, A's went 3-0.
  const pools: PoolResult[] = [
    {
      poolId: 1,
      poolName: "Pool A",
      rows: [
        row(11, 1, { matchWinPct: 1, setPct: 0.857, pointRatio: 1.3 }),
        row(12, 2, { matchWinPct: 0.667, setPct: 0.6, pointRatio: 1.1 }),
        row(13, 3, { matchWinPct: 0.333, setPct: 0.4, pointRatio: 0.95 }),
        row(14, 4, { matchWinPct: 0, setPct: 0.1, pointRatio: 0.7 }),
      ],
    },
    {
      poolId: 2,
      poolName: "Pool B",
      rows: [
        row(21, 1, { matchWinPct: 1, setPct: 1, pointRatio: 1.4 }),
        row(22, 2, { matchWinPct: 0.5, setPct: 0.5, pointRatio: 1 }),
        row(23, 3, { matchWinPct: 0, setPct: 0, pointRatio: 0.7 }),
      ],
    },
  ];

  it("orders by place first, then by rates across pools (fair to smaller pools)", () => {
    const seeds = seedFromPools(pools, { from: 1, to: 2 });
    expect(seeds.map((s) => s.teamId)).toEqual([21, 11, 12, 22]);
    expect(seeds[0]).toMatchObject({ seed: 1, label: "1st Pool B", place: 1 });
  });

  it("adds the best next-place teams when enabled", () => {
    const seeds = seedFromPools(pools, { from: 1, to: 1, bestOfNext: 1 });
    expect(seeds.map((s) => s.teamId)).toEqual([21, 11, 12]);
    expect(seeds[2]!.label).toBe("2nd Pool A");
  });

  it("lower brackets take later places; small pools contribute nobody for missing places", () => {
    const seeds = seedFromPools(pools, { from: 3, to: 4 });
    expect(seeds.map((s) => s.teamId)).toEqual([13, 23, 14]);
  });

  it("flags identical rates so an organizer can check", () => {
    const twin: PoolResult[] = [
      { poolId: 1, poolName: "Pool A", rows: [row(1, 1, { matchWinPct: 1, setPct: 1, pointRatio: 1.5 })] },
      { poolId: 2, poolName: "Pool B", rows: [row(2, 1, { matchWinPct: 1, setPct: 1, pointRatio: 1.5 })] },
    ];
    expect(seedFromPools(twin, { from: 1, to: 1 })[1]!.note).toContain("check manually");
  });
});

describe("bracketEntrantCount", () => {
  it("counts places that exist in each pool", () => {
    expect(bracketEntrantCount([4, 4, 4, 4, 3, 3], { from: 1, to: 2 })).toBe(12);
    expect(bracketEntrantCount([4, 4, 4, 4, 3, 3], { from: 3, to: 4 })).toBe(10);
    expect(bracketEntrantCount([4, 4, 3], { from: 1, to: 2, bestOfNext: 2 })).toBe(8);
  });
});

describe("seedFromRanking", () => {
  it("takes a slice of a single ranking", () => {
    const rows = [row(1, 1), row(2, 2), row(3, 3), row(4, 4)];
    expect(seedFromRanking(rows, { from: 2, to: 3 }).map((s) => [s.seed, s.teamId, s.label])).toEqual([
      [1, 2, "2nd Swiss"],
      [2, 3, "3rd Swiss"],
    ]);
  });
});

import { avoidSamePoolFirstRound, fixedSlotsFromPools, fixedSlotsFromRanking, resolveSlots, slotLabel } from "../seeding";
import { nextPowerOfTwo, seedLineOrder } from "../bracket";
import type { BracketSlot } from "../types";

/** First-round pairs (as slot indices) for n entrants. */
function firstRound(n: number): [number, number][] {
  const order = seedLineOrder(nextPowerOfTwo(n));
  const out: [number, number][] = [];
  for (let i = 0; i < order.length / 2; i++) {
    const a = order[2 * i]!;
    const b = order[2 * i + 1]!;
    if (b <= n) out.push([a - 1, b - 1]);
  }
  return out;
}
const poolId = (s: BracketSlot) => (s.kind === "place" ? s.poolId : null);

describe("fixed slots", () => {
  const pools = (sizes: number[]) => sizes.map((size, i) => ({ poolId: i + 1, poolName: `Pool ${"ABCDEF"[i]}`, size }));

  it("lists every pool's 1st, then every pool's 2nd", () => {
    const slots = fixedSlotsFromPools(pools([4, 4, 4, 4]), { from: 1, to: 2 });
    expect(slots).toHaveLength(8);
    expect(slots.slice(0, 4).every((s) => s.kind === "place" && s.place === 1)).toBe(true);
    expect(slots.slice(4).every((s) => s.kind === "place" && s.place === 2)).toBe(true);
  });

  it("never pairs two teams from the same pool in round 1", () => {
    for (const sizes of [[4, 4, 4], [4, 4, 4, 4], [4, 4, 4, 4, 3, 3], [5, 5, 5], [4, 4]]) {
      const slots = fixedSlotsFromPools(pools(sizes), { from: 1, to: 2 });
      for (const [a, b] of firstRound(slots.length)) {
        expect(poolId(slots[a]!), `sizes ${sizes} seeds ${a + 1} v ${b + 1}`).not.toBe(poolId(slots[b]!));
      }
    }
  });

  it("skips pools too small for a place, and adds best-next slots", () => {
    const slots = fixedSlotsFromPools(pools([4, 4, 3]), { from: 3, to: 4, bestOfNext: 0 });
    expect(slots.map((s) => (s.kind === "place" ? `${s.place}${s.poolId}` : "x"))).toHaveLength(5);
    const withBest = fixedSlotsFromPools(pools([4, 4, 3]), { from: 1, to: 2, bestOfNext: 2 });
    expect(withBest.slice(-2)).toEqual([
      { kind: "bestOf", place: 3, rank: 1 },
      { kind: "bestOf", place: 3, rank: 2 },
    ]);
  });

  it("labels slots", () => {
    const name = (id: number) => `Pool ${"ABC"[id - 1]}`;
    expect(slotLabel({ kind: "place", poolId: 2, place: 1 }, name)).toBe("1st Pool B");
    expect(slotLabel({ kind: "bestOf", place: 3, rank: 2 }, name)).toBe("2nd-best 3rd-place team");
    expect(slotLabel({ kind: "rank", place: 5 }, name)).toBe("5th Swiss");
  });

  it("resolves slots to the teams currently in those places", () => {
    const results = [
      { poolId: 1, poolName: "Pool A", rows: [row(11, 1, { matchWinPct: 1 }), row(12, 2), row(13, 3, { matchWinPct: 0.5 })] },
      { poolId: 2, poolName: "Pool B", rows: [row(21, 1), row(22, 2), row(23, 3, { matchWinPct: 0.4 })] },
    ];
    const slots: BracketSlot[] = [
      { kind: "place", poolId: 2, place: 1 },
      { kind: "place", poolId: 1, place: 4 },
      { kind: "bestOf", place: 3, rank: 1 },
    ];
    expect(resolveSlots(slots, results).map((r) => [r.teamId, r.label])).toEqual([
      [21, "1st Pool B"],
      [null, "4th Pool A"],
      [13, "Best 3rd-place team"],
    ]);
  });

  it("ranking slots for a Swiss-fed bracket", () => {
    expect(fixedSlotsFromRanking(6, { from: 5, to: 8 })).toEqual([
      { kind: "rank", place: 5 },
      { kind: "rank", place: 6 },
    ]);
  });

  it("avoidSamePoolFirstRound leaves already-valid orders alone", () => {
    const slots: BracketSlot[] = [
      { kind: "place", poolId: 1, place: 1 },
      { kind: "place", poolId: 2, place: 1 },
      { kind: "place", poolId: 1, place: 2 },
      { kind: "place", poolId: 2, place: 2 },
    ];
    // 1v4 = A v B, 2v3 = B v A: fine.
    expect(avoidSamePoolFirstRound(slots)).toEqual(slots);
  });
});

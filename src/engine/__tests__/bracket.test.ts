import { describe, it, expect } from "vitest";
import { buildBracket, resolveBracket, roundName, seedLineOrder, type BracketMatchState } from "../bracket";
import { DEFAULT_BEST_OF_3, type SlotSource } from "../types";

describe("seedLineOrder", () => {
  it("keeps top seeds apart", () => {
    expect(seedLineOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedLineOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
});

describe("buildBracket", () => {
  it("8 teams: 4 quarterfinals, 2 semis, final, optional 3rd place", () => {
    const b = buildBracket(8, { thirdPlace: true });
    expect(b.filter((m) => m.round === 1)).toHaveLength(4);
    expect(b.filter((m) => m.round === 2)).toHaveLength(2);
    expect(b.filter((m) => m.round === 3 && !m.thirdPlace)).toHaveLength(1);
    const third = b.find((m) => m.thirdPlace)!;
    expect([third.a.kind, third.b.kind]).toEqual(["loser", "loser"]);
    expect(b[0]!.a).toEqual({ kind: "seed", seed: 1 });
    expect(b[0]!.b).toEqual({ kind: "seed", seed: 8 });
  });

  it("12 teams: top 4 seeds get byes straight into round 2", () => {
    const b = buildBracket(12);
    const r1 = b.filter((m) => m.round === 1);
    expect(r1).toHaveLength(4);
    const r1Seeds = r1.flatMap((m) => [m.a, m.b]).map((s) => (s.kind === "seed" ? s.seed : 0));
    expect(r1Seeds.sort((x, y) => x - y)).toEqual([5, 6, 7, 8, 9, 10, 11, 12]);
    const r2 = b.filter((m) => m.round === 2);
    expect(r2).toHaveLength(4);
    const byeSeeds = r2.flatMap((m) => [m.a, m.b]).filter((s) => s.kind === "seed").map((s) => (s as { seed: number }).seed);
    expect(byeSeeds.sort()).toEqual([1, 2, 3, 4]);
    // Every team appears exactly once at entry.
    expect(b.length).toBe(11); // n - 1 matches in single elimination
  });

  it("3 teams: seed 1 waits in the final", () => {
    const b = buildBracket(3);
    expect(b).toHaveLength(2);
    expect(b[1]!.a).toEqual({ kind: "seed", seed: 1 });
  });

  it("later-round work team is the loser of a feeder match", () => {
    const b = buildBracket(4);
    expect(b.find((m) => m.round === 2)!.work).toEqual({ kind: "loser", key: "R1-0" });
  });

  it("names rounds from the end", () => {
    expect([1, 2, 3, 4].map((r) => roundName(r, 4))).toEqual(["Round of 16", "Quarterfinals", "Semifinals", "Final"]);
    expect(roundName(3, 3, true)).toBe("3rd place");
  });
});

// ---- resolution ----

const seed = (n: number): SlotSource => ({ kind: "seed", seed: n });
const win = (id: number): SlotSource => ({ kind: "winner", matchId: id });
const mk = (id: number, a: SlotSource, b: SlotSource, extra: Partial<BracketMatchState> = {}): BracketMatchState => ({
  id,
  aSource: a,
  bSource: b,
  workSource: null,
  teamAId: null,
  teamBId: null,
  workTeamId: null,
  status: "scheduled",
  sets: [],
  needsReview: false,
  overrides: {},
  ...extra,
});
const sweepA = [
  { a: 25, b: 20 },
  { a: 25, b: 20 },
];
const sweepB = [
  { a: 20, b: 25 },
  { a: 20, b: 25 },
];

describe("resolveBracket", () => {
  const seeds = new Map<number, number | null>([
    [1, 101],
    [2, 102],
    [3, 103],
    [4, 104],
  ]);

  it("fills first-round teams from seeds and leaves later rounds TBD", () => {
    const ms = [mk(1, seed(1), seed(4)), mk(2, seed(2), seed(3)), mk(3, win(1), win(2))];
    const u = resolveBracket(ms, seeds, DEFAULT_BEST_OF_3);
    expect(u.find((x) => x.id === 1)).toMatchObject({ teamAId: 101, teamBId: 104 });
    expect(u.find((x) => x.id === 3)).toBeUndefined(); // still TBD vs TBD, nothing to change
  });

  it("advances winners once semis are final", () => {
    const ms = [
      mk(1, seed(1), seed(4), { teamAId: 101, teamBId: 104, status: "final", sets: sweepB }),
      mk(2, seed(2), seed(3), { teamAId: 102, teamBId: 103, status: "final", sets: sweepA }),
      mk(3, win(1), win(2)),
    ];
    expect(resolveBracket(ms, seeds, DEFAULT_BEST_OF_3)).toEqual([
      { id: 3, teamAId: 104, teamBId: 102, workTeamId: null, needsReview: false, reviewReason: null },
    ]);
  });

  it("score correction flips the winner: unplayed final updates", () => {
    const ms = [
      mk(1, seed(1), seed(4), { teamAId: 101, teamBId: 104, status: "final", sets: sweepA }), // corrected: 1 now wins
      mk(2, seed(2), seed(3), { teamAId: 102, teamBId: 103, status: "final", sets: sweepA }),
      mk(3, win(1), win(2), { teamAId: 104, teamBId: 102 }), // filled before the correction
    ];
    const u = resolveBracket(ms, seeds, DEFAULT_BEST_OF_3);
    expect(u).toEqual([{ id: 3, teamAId: 101, teamBId: 102, workTeamId: null, needsReview: false, reviewReason: null }]);
  });

  it("score correction flips the winner: an already-played final is flagged, not changed", () => {
    const ms = [
      mk(1, seed(1), seed(4), { teamAId: 101, teamBId: 104, status: "final", sets: sweepA }),
      mk(2, seed(2), seed(3), { teamAId: 102, teamBId: 103, status: "final", sets: sweepA }),
      mk(3, win(1), win(2), { teamAId: 104, teamBId: 102, status: "final", sets: sweepA }),
    ];
    const u = resolveBracket(ms, seeds, DEFAULT_BEST_OF_3);
    expect(u).toHaveLength(1);
    expect(u[0]).toMatchObject({ id: 3, teamAId: 104, teamBId: 102, needsReview: true });
  });

  it("clears the flag when the correction is undone", () => {
    const ms = [
      mk(1, seed(1), seed(4), { teamAId: 101, teamBId: 104, status: "final", sets: sweepB }),
      mk(2, seed(2), seed(3), { teamAId: 102, teamBId: 103, status: "final", sets: sweepA }),
      mk(3, win(1), win(2), { teamAId: 104, teamBId: 102, status: "final", sets: sweepA, needsReview: true }),
    ];
    expect(resolveBracket(ms, seeds, DEFAULT_BEST_OF_3)).toEqual([
      { id: 3, teamAId: 104, teamBId: 102, workTeamId: null, needsReview: false, reviewReason: null },
    ]);
  });

  it("reopening a feeder returns the next match to TBD", () => {
    const ms = [
      mk(1, seed(1), seed(4), { teamAId: 101, teamBId: 104, status: "live", sets: [{ a: 25, b: 20 }] }),
      mk(2, seed(2), seed(3), { teamAId: 102, teamBId: 103, status: "final", sets: sweepA }),
      mk(3, win(1), win(2), { teamAId: 101, teamBId: 102 }),
    ];
    expect(resolveBracket(ms, seeds, DEFAULT_BEST_OF_3)).toContainEqual(
      expect.objectContaining({ id: 3, teamAId: null, teamBId: 102 }),
    );
  });

  it("hand-pinned teams are never changed or flagged", () => {
    const ms = [mk(1, seed(1), seed(4), { teamAId: 999, teamBId: 104, overrides: { teams: true } })];
    expect(resolveBracket(ms, seeds, DEFAULT_BEST_OF_3)).toEqual([]);
  });

  it("re-seeding swaps teams in unplayed first-round matches", () => {
    const ms = [mk(1, seed(1), seed(4), { teamAId: 101, teamBId: 104 })];
    const swapped = new Map(seeds).set(1, 104).set(4, 101);
    expect(resolveBracket(ms, swapped, DEFAULT_BEST_OF_3)[0]).toMatchObject({ teamAId: 104, teamBId: 101 });
  });

  it("fills the work team from the feeder loser", () => {
    const ms = [
      mk(1, seed(1), seed(4), { teamAId: 101, teamBId: 104, status: "final", sets: sweepA }),
      mk(2, seed(2), seed(3)),
      mk(3, win(1), win(2), { workSource: { kind: "loser", matchId: 1 } }),
    ];
    expect(resolveBracket(ms, seeds, DEFAULT_BEST_OF_3).find((u) => u.id === 3)).toMatchObject({ teamAId: 101, workTeamId: 104 });
  });
});

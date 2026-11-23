import { describe, it, expect } from "vitest";
import { BOX_H, layoutBracket } from "./bracketLayout";
import type { SnapMatch } from "./snapshot";

const m = (id: number, round: number, a: SnapMatch["aSrc"], b: SnapMatch["bSrc"]): SnapMatch => ({
  id, number: id, stageId: 1, poolId: null, round, pos: id, a: null, b: null, work: null, aSrc: a, bSrc: b,
  courtId: null, queue: null, est: null, notBefore: null, start: null, end: null, status: "scheduled", sets: [],
  changedAt: null, review: false, stream: null, fmt: null, tag: null,
});
const seed = (s: number) => ({ kind: "seed" as const, seed: s });
const win = (id: number) => ({ kind: "winner" as const, matchId: id });
const lose = (id: number) => ({ kind: "loser" as const, matchId: id });

describe("layoutBracket", () => {
  it("centers each match between its feeders and connects them", () => {
    const L = layoutBracket([m(1, 1, seed(1), seed(4)), m(2, 1, seed(2), seed(3)), m(3, 2, win(1), win(2))]);
    const y = new Map(L.placed.map((p) => [p.m.id, p.y]));
    expect(y.get(3)).toBe((y.get(1)! + y.get(2)!) / 2);
    expect(L.edges).toEqual([
      { from: 1, to: 3, side: "a" },
      { from: 2, to: 3, side: "b" },
    ]);
    const x = new Map(L.placed.map((p) => [p.m.id, p.x]));
    expect(x.get(3)).toBeGreaterThan(x.get(1)!);
  });

  it("leaves room for byes and puts the third-place match under the final", () => {
    // 6 teams: seeds 1 and 2 have byes into the semis.
    const L = layoutBracket([
      m(1, 1, seed(4), seed(5)),
      m(2, 1, seed(3), seed(6)),
      m(3, 2, seed(1), win(1)),
      m(4, 2, seed(2), win(2)),
      m(5, 3, win(3), win(4)),
      m(6, 3, lose(3), lose(4)),
    ]);
    const p = new Map(L.placed.map((x) => [x.m.id, x]));
    // No two boxes in the same column overlap.
    for (const a of L.placed) for (const b of L.placed) if (a !== b && a.x === b.x) expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(BOX_H);
    expect(p.get(6)!.x).toBe(p.get(5)!.x);
    expect(p.get(6)!.y).toBeGreaterThan(p.get(5)!.y);
    expect(L.third?.id).toBe(6);
  });
});

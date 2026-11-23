import { describe, it, expect } from "vitest";
import { fromTemplate, toTemplate, type FormatPlan } from "../plan";

const plan = {
  phases: [],
  blocks: [
    { id: "b1", kind: "bracket", name: "Gold", lines: [{ kind: "team", teamId: 7 }, { kind: "seed", seed: 2 }], rounds: [{ start: null, courtIds: [11, 12] }], matches: { "1-0": { courtId: 12 } } },
  ],
} as unknown as FormatPlan;

describe("templates", () => {
  it("turns teams into seeds and maps courts by position", () => {
    const t = toTemplate(plan, (id) => (id === 7 ? 5 : null), [11, 12, 13]);
    expect((t.plan.blocks[0] as { lines: unknown[] }).lines[0]).toEqual({ kind: "seed", seed: 5 });
    const loaded = fromTemplate(t.plan, t.courtIds, [21, 22]) as unknown as { blocks: { rounds: { courtIds: number[] }[]; matches: Record<string, { courtId: number }> }[] };
    expect(loaded.blocks[0]!.rounds[0]!.courtIds).toEqual([21, 22]);
    expect(loaded.blocks[0]!.matches["1-0"]!.courtId).toBe(22);
  });

  it("drops courts the new tournament doesn't have", () => {
    const loaded = fromTemplate(plan, [11, 12], [21]) as unknown as { blocks: { rounds: { courtIds: number[] }[]; matches: Record<string, { courtId: number | null }> }[] };
    expect(loaded.blocks[0]!.rounds[0]!.courtIds).toEqual([21]);
    expect(loaded.blocks[0]!.matches["1-0"]!.courtId).toBeNull();
  });
});

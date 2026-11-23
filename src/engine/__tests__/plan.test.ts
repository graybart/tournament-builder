import { describe, expect, it } from "vitest";
import { checkPlan, srcKey, type FormatPlan } from "../plan";
import { gtClassicPlan } from "@/db/presets";

describe("format plan", () => {
  it("keys sources the same whatever the key order", () => {
    expect(srcKey({ kind: "place", block: "p", pool: 0, place: 4 })).toBe(srcKey(JSON.parse('{"place":4,"pool":0,"kind":"place","block":"p"}')));
  });
  it("finds no problems in the GT Classic plan", () => {
    const plan: FormatPlan = gtClassicPlan([1, 2, 3, 4, 5, 6]);
    const issues = checkPlan(plan, { seeds: 24, teams: [] });
    expect(issues).toEqual([]);
  });
  it("flags a seed used twice", () => {
    const plan = gtClassicPlan([1, 2, 3, 4, 5, 6]);
    const sw = plan.blocks.find((b) => b.kind === "swiss")!;
    if (sw.kind === "swiss") sw.teams[1] = { kind: "seed", seed: 1 };
    expect(checkPlan(plan, { seeds: 24, teams: [] }).some((i) => i.level === "error" && i.message.includes("Seed 1"))).toBe(true);
  });
});

describe("Swiss refs and pools", () => {
  it("offers earlier Swiss matches as refs and counts each wave's matches", async () => {
    const { swissMatchOptions, waveMatchCounts, waveGroupsOf } = await import("../plan");
    const plan = gtClassicPlan([1, 2, 3, 4, 5, 6]);
    const sw = plan.blocks.find((b) => b.kind === "swiss")!;
    if (sw.kind !== "swiss") throw new Error();
    expect(waveMatchCounts(sw, 1)).toEqual([4, 4]);
    expect(waveMatchCounts(sw, 3)).toEqual([4, 2]);
    expect(waveGroupsOf(sw, 2).map((g) => g.map((x) => `${x.wins}-${x.losses}`))).toEqual([["0-1"], ["1-0"]]);
    const opts = swissMatchOptions(sw, 1, 1).map((o) => o.label);
    expect(opts).toContain("Loser of 1A match 2");
    expect(swissMatchOptions(sw, 1, 0)).toEqual([]);
  });
  it("lets teams be placed in pools by hand", async () => {
    const { poolGroups } = await import("../plan");
    const plan = gtClassicPlan([1, 2, 3, 4, 5, 6]);
    const p = plan.blocks.find((b) => b.kind === "pools")!;
    if (p.kind !== "pools") throw new Error();
    expect(poolGroups(p)).toEqual([[0, 3, 4, 7], [1, 2, 5, 6]]);
    expect(poolGroups({ ...p, assign: [1, 0, null, null, null, null, null, null] })).toEqual([[1, 3, 4, 7], [0, 2, 5, 6]]);
  });
});

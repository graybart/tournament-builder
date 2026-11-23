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

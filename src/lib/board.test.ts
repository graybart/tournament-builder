import { describe, it, expect } from "vitest";
import { boardToSets, parseBoardPayload } from "./board";

describe("parseBoardPayload", () => {
  it("accepts left/right and optional fields", () => {
    const r = parseBoardPayload({ left: 18, right: 15, set: 2, sets: [{ left: 25, right: 21 }], serving: "left" });
    expect(r).toEqual({ ok: true, state: { left: 18, right: 15, set: 2, sets: [{ left: 25, right: 21 }], serving: "left" } });
  });
  it("accepts home/away spelling", () => {
    expect(parseBoardPayload({ home: 3, away: 4 })).toEqual({ ok: true, state: { left: 3, right: 4 } });
  });
  it("rejects bad numbers", () => {
    expect(parseBoardPayload({ left: -1, right: 2 }).ok).toBe(false);
    expect(parseBoardPayload({ left: 1 }).ok).toBe(false);
    expect(parseBoardPayload({ left: 1, right: 2, sets: [{ left: "x" }] }).ok).toBe(false);
    expect(parseBoardPayload("nope").ok).toBe(false);
  });
});

describe("boardToSets", () => {
  const state = { left: 10, right: 8, sets: [{ left: 25, right: 21 }, { left: 19, right: 25 }] };
  it("maps sides to teams, switching each set", () => {
    expect(boardToSets(state, { aStartsLeft: true, switchSides: true })).toEqual([
      { a: 25, b: 21 },
      { a: 25, b: 19 },
      { a: 10, b: 8 },
    ]);
  });
  it("keeps sides fixed when teams don't switch", () => {
    expect(boardToSets(state, { aStartsLeft: false, switchSides: false })).toEqual([
      { a: 21, b: 25 },
      { a: 25, b: 19 },
      { a: 8, b: 10 },
    ]);
  });
  it("skips an untouched current set", () => {
    expect(boardToSets({ left: 0, right: 0, sets: [{ left: 25, right: 20 }] }, { aStartsLeft: true, switchSides: true })).toEqual([{ a: 25, b: 20 }]);
  });
});

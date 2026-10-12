import { describe, it, expect } from "vitest";
import { poolName, poolSizes, snakeDistribute, orderBySeed } from "../pools";

describe("poolName", () => {
  it("letters then double letters", () => {
    expect([0, 1, 25, 26, 27].map(poolName)).toEqual(["A", "B", "Z", "AA", "AB"]);
  });
});

describe("poolSizes", () => {
  it("splits evenly", () => expect(poolSizes(24, 6)).toEqual([4, 4, 4, 4, 4, 4]));
  it("puts extra teams in the first pools", () =>
    expect(poolSizes(22, 6)).toEqual([4, 4, 4, 4, 3, 3]));
  it("handles more pools than teams", () => expect(poolSizes(2, 3)).toEqual([1, 1, 0]));
  it("rejects zero pools", () => expect(() => poolSizes(10, 0)).toThrow());
});

describe("snakeDistribute", () => {
  it("snakes 8 teams into 2 pools", () => {
    expect(snakeDistribute([1, 2, 3, 4, 5, 6, 7, 8], [4, 4])).toEqual([
      [1, 4, 5, 8],
      [2, 3, 6, 7],
    ]);
  });

  it("respects uneven pool sizes", () => {
    const teams = Array.from({ length: 10 }, (_, i) => i + 1);
    const pools = snakeDistribute(teams, [4, 3, 3]);
    expect(pools.map((p) => p.length)).toEqual([4, 3, 3]);
    expect(pools.flat().sort((a, b) => a - b)).toEqual(teams);
    // Top three seeds land in different pools.
    expect(pools.map((p) => p[0])).toEqual([1, 2, 3]);
  });

  it("throws when capacities don't match the team count", () => {
    expect(() => snakeDistribute([1, 2, 3], [2, 2])).toThrow();
  });
});

describe("orderBySeed", () => {
  it("puts seeded teams first, keeping unseeded in input order", () => {
    const teams = [
      { n: "x", seed: null },
      { n: "b", seed: 2 },
      { n: "y", seed: null },
      { n: "a", seed: 1 },
    ];
    expect(orderBySeed(teams).map((t) => t.n)).toEqual(["a", "b", "x", "y"]);
  });
});

import { describe, it, expect } from "vitest";
import { clubMismatches, namePrefix } from "./clubCheck";

describe("clubMismatches", () => {
  it("strips the team marker", () => {
    expect(namePrefix("Auburn A")).toBe("auburn");
    expect(namePrefix("Mizuno 16")).toBe("mizuno");
    expect(namePrefix("Seattle Juniors")).toBe("seattle juniors");
  });

  it("flags a team whose siblings list another club", () => {
    const m = clubMismatches([
      { name: "Auburn A", club: "Anderson" },
      { name: "Auburn B", club: "Auburn VBC" },
      { name: "Auburn C", club: "Auburn VBC" },
      { name: "Anderson A", club: "Anderson" },
    ]);
    expect([...m]).toEqual([[0, "Auburn VBC"]]);
  });

  it("flags a lone team when another club matches its name", () => {
    const m = clubMismatches([
      { name: "Auburn A", club: "Anderson" },
      { name: "Anderson A", club: "Anderson" },
      { name: "Auburn Elite", club: "Auburn" },
    ]);
    expect(m.get(0)).toBe("Auburn");
    expect(m.size).toBe(1);
  });

  it("leaves unrelated names alone", () => {
    expect(clubMismatches([{ name: "Thunder", club: "Rainier" }, { name: "Rainier A", club: "Rainier" }]).size).toBe(0);
  });
});

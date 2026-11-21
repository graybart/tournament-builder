import { describe, it, expect } from "vitest";
import { parseTeamList, splitLine } from "../csv";

describe("splitLine", () => {
  it("handles quoted commas and escaped quotes", () => {
    expect(splitLine('"Atlanta, GA 16s","He said ""hi""",3', ",")).toEqual([
      "Atlanta, GA 16s",
      'He said "hi"',
      "3",
    ]);
  });
});

describe("parseTeamList", () => {
  it("parses a plain list of names", () => {
    const r = parseTeamList("Team One\nTeam Two\n\n");
    expect(r.rows.map((x) => x.name)).toEqual(["Team One", "Team Two"]);
    expect(r.errors).toEqual([]);
  });

  it("parses headed CSV in any column order", () => {
    const r = parseTeamList("Seed,Team,Club,Pool\n2,Buzz,GT,A\n1,Jackets,GT,B");
    expect(r.rows).toEqual([
      { line: 2, name: "Buzz", club: "GT", seed: 2, pool: "A", division: null },
      { line: 3, name: "Jackets", club: "GT", seed: 1, pool: "B", division: null },
    ]);
  });

  it("parses tab-separated paste from a spreadsheet", () => {
    const r = parseTeamList("Name\tClub\nAlpha\tClub X\nBeta\tClub Y");
    expect(r.rows.map((x) => [x.name, x.club])).toEqual([
      ["Alpha", "Club X"],
      ["Beta", "Club Y"],
    ]);
  });

  it("reports duplicates, missing names and bad seeds", () => {
    const r = parseTeamList("name,club,seed\nA,x,1\na,y,2\n,z,3\nB,w,first");
    expect(r.rows.map((x) => x.name)).toEqual(["A", "B"]);
    expect(r.rows[1]!.seed).toBeNull();
    expect(r.errors.map((e) => e.line)).toEqual([3, 4, 5]);
  });

  it("reads a division column", () => {
    const r = parseTeamList("team,division\nA,18 Open\nB,16 Club");
    expect(r.rows.map((x) => x.division)).toEqual(["18 Open", "16 Club"]);
  });

  it("handles Windows line endings", () => {
    expect(parseTeamList("A\r\nB\r\n").rows).toHaveLength(2);
  });
});

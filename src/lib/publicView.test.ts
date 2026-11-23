import { describe, it, expect } from "vitest";
import { View, isThirdPlace } from "./publicView";
import type { Snapshot, SnapMatch } from "./snapshot";
import { DEFAULT_BEST_OF_3, DEFAULT_POOL_FORMAT } from "@/engine/types";

const T = (min: number) => new Date(Date.UTC(2026, 9, 17, 12, min)).toISOString();

function match(o: Partial<SnapMatch> & { id: number }): SnapMatch {
  return {
    number: o.id,
    stageId: 1,
    poolId: 10,
    round: 1,
    pos: null,
    a: null,
    b: null,
    work: null,
    aSrc: null,
    bSrc: null,
    courtId: 100,
    queue: 0,
    est: null,
    notBefore: null,
    start: null,
    end: null,
    status: "scheduled",
    sets: [],
    changedAt: null,
    review: false,
    stream: null,
    fmt: null,
    tag: null,
    ...o,
  };
}

function snap(matches: SnapMatch[], extra: Partial<Snapshot> = {}): Snapshot {
  return {
    rev: 1,
    updatedAt: T(0),
    generatedAt: T(0),
    tournament: { name: "T", slug: "t", venue: "", startDate: "2026-10-17", endDate: "2026-10-17", timezone: "America/New_York", staleAfterMinutes: 3, minutesPerMatch: 50, multiDivision: false, about: "", logoUrl: "" },
    divisions: [{ id: 1, name: "Open", code: "", courtIds: [] }],
    courts: [{ id: 100, name: "Court 1", stream: null }, { id: 200, name: "Court 2", stream: null }],
    teams: [1, 2, 3, 4].map((id) => ({ id, name: `Team ${id}`, club: "", divisionId: 1 })),
    stages: [
      { id: 1, divisionId: 1, type: "pool", name: "Pool Play", order: 0, format: DEFAULT_POOL_FORMAT, startsAt: T(0), sourceStageId: null, rounds: null, byes: [], entry: null, seeding: null },
      { id: 2, divisionId: 1, type: "bracket", name: "Gold", order: 1, format: DEFAULT_BEST_OF_3, startsAt: null, sourceStageId: 1, rounds: null, byes: [], entry: { from: 1, to: 2 }, seeding: "fixed" },
    ],
    pools: [{ id: 10, stageId: 1, name: "Pool A", teamIds: [1, 2, 3, 4], standings: [], completed: 0, total: 0, overridden: false }],
    matches,
    seeds: { 2: [{ seed: 1, teamId: 1, label: "1st Pool A", slot: { kind: "place", poolId: 10, place: 1 } }, { seed: 2, teamId: null, label: "2nd Pool A", slot: { kind: "place", poolId: 10, place: 2 } }] },
    swiss: {},
    ...extra,
  };
}

describe("public View", () => {
  const pool = [
    match({ id: 1, a: 1, b: 2, work: 3, queue: 0, status: "final", start: T(0), end: T(45), sets: [{ a: 25, b: 20 }, { a: 20, b: 25 }] }),
    match({ id: 2, a: 3, b: 4, work: 1, queue: 1, status: "live", start: T(45) }),
    match({ id: 3, a: 1, b: 3, queue: 2 }),
  ];
  const gold = [
    match({ id: 4, stageId: 2, poolId: null, round: 1, pos: 0, a: 1, b: null, aSrc: { kind: "seed", seed: 1 }, bSrc: { kind: "seed", seed: 2 }, courtId: 200, queue: 0 }),
    match({ id: 5, stageId: 2, poolId: null, round: 2, pos: 0, aSrc: { kind: "winner", matchId: 4 }, bSrc: { kind: "seed", seed: 3 }, courtId: 200, queue: 1 }),
  ];

  it("lists a team's play and work duties in time order", () => {
    const v = new View(snap([...pool, ...gold]), new Date(T(50)));
    expect(v.teamDuties(1).map((d) => [d.m.id, d.role])).toEqual([
      [1, "play"],
      [2, "work"],
      [3, "play"],
      [4, "play"],
    ]);
  });

  it("re-estimates times from now: a long-running live match pushes the next one", () => {
    const v = new View(snap(pool), new Date(T(110)));
    // Live match started at :45 and is still going at 1:50 → next starts no earlier than now.
    expect(v.startOf(pool[2]!)!.toISOString()).toBe(T(110));
  });

  it("labels split results and placeholders", () => {
    const v = new View(snap([...pool, ...gold]), new Date(T(50)));
    expect(v.resultFor(pool[0]!, 1)).toBe("Split 1–1");
    expect(v.slotName(gold[0]!, "b")).toEqual({ name: "2nd Pool A", placeholder: true });
    expect(v.slotName(gold[1]!, "a")).toEqual({ name: "Winner of M4", placeholder: true });
    expect(v.label(gold[1]!)).toBe("Gold · Final");
  });

  it("shows the bracket as projected while pool play is unfinished, and the next match if they win", () => {
    const v = new View(snap([...pool, ...gold]), new Date(T(50)));
    expect(v.bracketStatus(2)).toBe("projected");
    const path = v.bracketPath(1, 2);
    expect(path.seed).toBe(1);
    expect(path.matches.map((m) => m.id)).toEqual([4]);
    expect(path.ifWin?.id).toBe(5);
  });

  it("now and next on a court", () => {
    const v = new View(snap(pool), new Date(T(50)));
    const nn = v.nowAndNext(100);
    expect([nn.now?.id, nn.next?.id, nn.remaining]).toEqual([2, 3, 2]);
  });

  it("flags recently corrected scores for 15 minutes", () => {
    const m = match({ id: 9, status: "final", changedAt: T(0), sets: [{ a: 25, b: 1 }] });
    expect(new View(snap([m]), new Date(T(10))).isUpdated(m)).toBe(true);
    expect(new View(snap([m]), new Date(T(20))).isUpdated(m)).toBe(false);
  });

  it("detects third-place matches", () => {
    expect(isThirdPlace({ round: 3, aSrc: { kind: "loser", matchId: 1 }, bSrc: { kind: "loser", matchId: 2 } }, 3)).toBe(true);
    expect(isThirdPlace({ round: 3, aSrc: { kind: "winner", matchId: 1 }, bSrc: { kind: "winner", matchId: 2 } }, 3)).toBe(false);
  });
});

describe("public View: divisions, futures and final standings", () => {
  const pool = [
    match({ id: 1, a: 1, b: 2, queue: 0, status: "final", sets: [{ a: 25, b: 20 }, { a: 25, b: 20 }] }),
    match({ id: 2, a: 3, b: 4, queue: 1 }),
  ];
  // 4-team bracket with a third-place match: semis 10, 11; final 12; third 13.
  const sf = (id: number, s1: number, s2: number, o: Partial<SnapMatch> = {}) =>
    match({ id, stageId: 2, poolId: null, round: 1, pos: id - 10, aSrc: { kind: "seed", seed: s1 }, bSrc: { kind: "seed", seed: s2 }, courtId: 200, ...o });
  const bracket = (done: boolean): SnapMatch[] => {
    const fin = done ? { status: "final" as const, sets: [{ a: 25, b: 10 }, { a: 25, b: 10 }] } : {};
    return [
      sf(10, 1, 4, { a: 1, b: 4, ...fin }),
      sf(11, 2, 3, { a: 2, b: 3, ...fin }),
      match({ id: 12, stageId: 2, poolId: null, round: 2, pos: 0, a: done ? 1 : null, b: done ? 2 : null, aSrc: { kind: "winner", matchId: 10 }, bSrc: { kind: "winner", matchId: 11 }, ...fin }),
      match({ id: 13, stageId: 2, poolId: null, round: 2, pos: 1, a: done ? 4 : null, b: done ? 3 : null, aSrc: { kind: "loser", matchId: 10 }, bSrc: { kind: "loser", matchId: 11 }, ...fin }),
    ];
  };
  const seeds = {
    2: [1, 2, 3, 4].map((seed) => ({
      seed,
      teamId: seed,
      label: `${seed === 1 || seed === 4 ? 1 : 2}${seed === 1 || seed === 4 ? "st" : "nd"} Pool A`,
      slot: { kind: "place" as const, poolId: 10, place: seed === 1 ? 1 : seed === 2 ? 2 : seed === 3 ? 3 : 4 },
    })),
  };

  it("says where each pool place goes, with the actual first match for fixed lines", () => {
    const v = new View(snap([...pool, ...bracket(false)], { seeds }), new Date(T(0)));
    const f = v.placeFutures(10);
    expect(f.map((x) => [x.place, x.stage?.name, x.match?.id])).toEqual([
      [1, "Gold", 10],
      [2, "Gold", 11],
      [3, "Gold", 11],
      [4, "Gold", 10],
    ]);
    expect(f[0]!.opponent).toBe("Team 4"); // seed 4 is already known
  });

  it("finishing places come from a completed bracket, including the third-place match", () => {
    const v = new View(snap([...pool, ...bracket(true)], { seeds }), new Date(T(0)));
    expect([...v.bracketFinish(2)!.entries()].sort()).toEqual([
      [1, 1],
      [2, 2],
      [3, 4],
      [4, 3],
    ]);
    expect(v.divisionStandings(1).map((r) => [r.teamId, r.finish])).toEqual([
      [1, 1],
      [2, 2],
      [4, 3],
      [3, 4],
    ]);
  });

  it("final standings stay pending until the bracket is done", () => {
    const v = new View(snap([...pool, ...bracket(false)], { seeds }), new Date(T(0)));
    expect(v.bracketFinish(2)).toBeNull();
    expect(v.divisionStandings(1).every((r) => r.finish === null)).toBe(true);
  });

  it("records count every final match, including splits", () => {
    const split = match({ id: 20, a: 1, b: 3, status: "final", sets: [{ a: 25, b: 20 }, { a: 20, b: 25 }] });
    const v = new View(snap([...pool, split]), new Date(T(0)));
    expect(v.recordOf(1)).toMatchObject({ wins: 1, losses: 0, splits: 1, setsWon: 3, setsLost: 1, pointsFor: 95, pointsAgainst: 85 });
  });

  it("groups a division's stages into rounds: pools, then brackets", () => {
    const v = new View(snap([...pool, ...bracket(false)], { seeds }), new Date(T(0)));
    expect(v.roundsOfDivision(1).map((r) => [r.label, r.stages.map((s) => s.id)])).toEqual([
      ["R1 Pools", [1]],
      ["R2 Brackets", [2]],
    ]);
  });

  it("uses a match's own stream link before its court's", () => {
    const m1 = match({ id: 30, stream: "https://a.example" });
    const m2 = match({ id: 31, courtId: 100 });
    const s = snap([m1, m2], { courts: [{ id: 100, name: "Court 1", stream: "https://court.example" }] });
    const v = new View(s, new Date(T(0)));
    expect(v.streamOf(m1)).toBe("https://a.example");
    expect(v.streamOf(m2)).toBe("https://court.example");
  });
});

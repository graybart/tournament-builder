import { describe, it, expect } from "vitest";
import { estimateQueue, findConflicts, type ScheduledMatch } from "../queue";

const T0 = new Date("2026-10-17T12:00:00Z");
const at = (min: number) => new Date(T0.getTime() + min * 60_000);

describe("estimateQueue", () => {
  it("chains matches back to back from the stage start", () => {
    const est = estimateQueue(
      [1, 2, 3].map((id) => ({ id, status: "scheduled" as const, stageStart: T0 })),
      50,
    );
    expect(est.get(1)!.start).toEqual(at(0));
    expect(est.get(2)!.start).toEqual(at(50));
    expect(est.get(3)!.start).toEqual(at(100));
  });

  it("respects a pinned not-before time", () => {
    const est = estimateQueue(
      [
        { id: 1, status: "scheduled", stageStart: T0 },
        { id: 2, status: "scheduled", stageStart: T0, notBefore: at(90) },
        { id: 3, status: "scheduled", stageStart: T0 },
      ],
      50,
    );
    expect(est.get(2)!.start).toEqual(at(90));
    expect(est.get(3)!.start).toEqual(at(140));
  });

  it("anchors on real times once matches finish early or late", () => {
    const est = estimateQueue(
      [
        { id: 1, status: "final", actualStart: at(0), actualEnd: at(35), stageStart: T0 },
        { id: 2, status: "scheduled", stageStart: T0 },
      ],
      50,
    );
    expect(est.get(2)!.start).toEqual(at(35));
  });

  it("with `now`, a long-running live match pushes the queue back", () => {
    const est = estimateQueue(
      [
        { id: 1, status: "live", actualStart: at(0), stageStart: T0 },
        { id: 2, status: "scheduled", stageStart: T0 },
      ],
      50,
      at(70),
    );
    expect(est.get(1)!.end).toEqual(at(70));
    expect(est.get(2)!.start).toEqual(at(70));
  });

  it("with `now`, an unstarted match is never estimated in the past", () => {
    const est = estimateQueue([{ id: 1, status: "scheduled", stageStart: T0 }], 50, at(20));
    expect(est.get(1)!.start).toEqual(at(20));
  });
});

describe("findConflicts", () => {
  const names: Record<number, string> = { 1: "Alpha", 2: "Beta", 3: "Gamma", 4: "Delta", 5: "Echo" };
  const m = (o: Partial<Omit<ScheduledMatch, "start">> & { id: number; start: number }): ScheduledMatch => ({
    number: o.id,
    courtId: 1,
    queueOrder: 0,
    teamAId: null,
    teamBId: null,
    workTeamId: null,
    ...o,
    start: at(o.start),
    end: at(o.start + 50),
  });
  const run = (ms: ScheduledMatch[]) => findConflicts(ms, (id) => names[id] ?? `#${id}`);

  it("flags a team playing on two courts at once", () => {
    const c = run([
      m({ id: 1, start: 0, courtId: 1, teamAId: 1, teamBId: 2 }),
      m({ id: 2, start: 0, courtId: 2, teamAId: 1, teamBId: 3 }),
    ]);
    expect(c.filter((x) => x.kind === "double_booked")).toHaveLength(1);
    expect(c[0]!.severity).toBe("error");
    expect(c[0]!.message).toContain("Alpha");
  });

  it("flags a team working while it plays elsewhere", () => {
    const c = run([
      m({ id: 1, start: 0, courtId: 1, teamAId: 1, teamBId: 2, workTeamId: 3 }),
      m({ id: 2, start: 10, courtId: 2, teamAId: 3, teamBId: 4 }),
    ]);
    expect(c.some((x) => x.kind === "double_booked" && x.teamId === 3)).toBe(true);
  });

  it("flags a team that plays and works the same match", () => {
    const c = run([m({ id: 1, start: 0, teamAId: 1, teamBId: 2, workTeamId: 1 })]);
    expect(c.some((x) => x.kind === "double_booked")).toBe(true);
  });

  it("back-to-back on the same court is info; across courts is a warning", () => {
    const same = run([
      m({ id: 1, start: 0, courtId: 1, teamAId: 1, teamBId: 2 }),
      m({ id: 2, start: 50, courtId: 1, teamAId: 1, teamBId: 3 }),
    ]);
    expect(same.map((x) => [x.kind, x.severity])).toEqual([["back_to_back", "info"]]);
    const cross = run([
      m({ id: 1, start: 0, courtId: 1, teamAId: 1, teamBId: 2 }),
      m({ id: 2, start: 50, courtId: 2, teamAId: 1, teamBId: 3 }),
    ]);
    expect(cross.map((x) => x.kind)).toEqual(["back_to_back_courts"]);
  });

  it("three in a row is a warning; a gap resets the streak", () => {
    const c = run([
      m({ id: 1, start: 0, teamAId: 1, teamBId: 2 }),
      m({ id: 2, start: 50, teamAId: 1, teamBId: 3 }),
      m({ id: 3, start: 100, teamAId: 1, teamBId: 4 }),
      m({ id: 4, start: 200, teamAId: 1, teamBId: 5 }),
    ]);
    expect(c.filter((x) => x.kind === "three_in_a_row")).toHaveLength(1);
  });

  it("working right after playing is fine", () => {
    const c = run([
      m({ id: 1, start: 0, teamAId: 1, teamBId: 2 }),
      m({ id: 2, start: 50, teamAId: 3, teamBId: 4, workTeamId: 1 }),
    ]);
    expect(c).toEqual([]);
  });

  it("reports matches without a court", () => {
    expect(run([m({ id: 1, start: 0, courtId: null })]).map((x) => x.kind)).toEqual(["unassigned"]);
  });
});

import { estimateSchedule, type PlanItem } from "../queue";

describe("estimateSchedule", () => {
  const item = (o: Partial<PlanItem> & { id: number }): PlanItem => ({
    status: "scheduled",
    courtId: 1,
    queueOrder: 0,
    stageOrder: 0,
    feeders: [],
    stageStart: T0,
    ...o,
  });

  it("a final waits for both semis, even on other courts", () => {
    const est = estimateSchedule(
      [
        item({ id: 1, courtId: 1, queueOrder: 0 }), // semi 1, court 1, 0-50
        item({ id: 2, courtId: 2, queueOrder: 0, notBefore: at(30) }), // semi 2, court 2, 30-80
        item({ id: 3, courtId: 1, queueOrder: 1, feeders: [1, 2] }), // final on court 1
      ],
      50,
    );
    expect(est.get(3)!.start).toEqual(at(80));
  });

  it("a later stage waits for the earlier stage's last match", () => {
    const est = estimateSchedule(
      [
        item({ id: 1, courtId: 1, queueOrder: 0, stageOrder: 0 }),
        item({ id: 2, courtId: 1, queueOrder: 1, stageOrder: 0 }), // pool play ends at 100 on court 1
        item({ id: 3, courtId: 2, queueOrder: 0, stageOrder: 1 }), // bracket on idle court 2
      ],
      50,
    );
    expect(est.get(3)!.start).toEqual(at(100));
  });
});

import { findStageOrderIssues } from "../queue";

describe("findStageOrderIssues", () => {
  const it2 = (id: number, courtId: number, q: number, stageOrder: number) => ({
    id,
    number: id,
    courtId,
    queueOrder: q,
    stageOrder,
    stageName: stageOrder === 0 ? "Pool Play" : "Gold",
  });
  it("flags a bracket match queued ahead of pool matches", () => {
    const issues = findStageOrderIssues([it2(1, 1, 0, 0), it2(9, 1, 1, 1), it2(2, 1, 2, 0), it2(3, 1, 3, 0)], () => "Court 1");
    expect(issues).toHaveLength(1);
    expect(issues[0]!.matchIds).toEqual([9]);
    expect(issues[0]!.message).toBe("M9 (Gold) is queued before 2 Pool Play matches on Court 1.");
  });
  it("is quiet when stages are in order on every court", () => {
    expect(findStageOrderIssues([it2(1, 1, 0, 0), it2(9, 1, 1, 1), it2(2, 2, 0, 0)], () => "")).toEqual([]);
  });
});

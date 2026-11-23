// Ready-made formats. GT Classic: Swiss (seeds 1–16) and two pools (17–24) in the morning, then
// a Silver play-in and Gold/Silver/Bronze brackets. Everything it creates stays editable.
import { and, eq } from "drizzle-orm";
import type { Tx } from "./client";
import { divisions } from "./schema";
import { ScheduleError } from "./schedule";
import { stagesOf } from "./brackets";
import { courtsOf } from "./format";
import { applyPlan } from "./plan";
import { seedRange, type FormatPlan, type PlanBlock, type Src } from "@/engine/plan";
import type { MatchFormat } from "@/engine/types";

export const GT_FORMATS = {
  swiss: { mode: "best_of", sets: 3, targets: [25, 25, 15], winBy: 2, startAt: 4, cap: 29 },
  oneSet: { mode: "best_of", sets: 1, targets: [25], winBy: 2 },
  pool: { mode: "fixed_sets", sets: 2, targets: [25, 25], winBy: 2, startAt: 4, cap: 29 },
  bo3: { mode: "best_of", sets: 3, targets: [25, 25, 15], winBy: 2, startAt: 4, cap: null },
  oneSetFrom4: { mode: "best_of", sets: 1, targets: [25], winBy: 2, startAt: 4 },
} satisfies Record<string, MatchFormat>;

export const GT_TIMES = {
  r1a: "09:15",
  r1b: "10:15",
  r2a: "11:15",
  r2b: "12:15",
  r3a: "13:15",
  r3b: "13:45",
  playIn: "13:45",
  pools: "09:15",
  goldQF: "14:30",
  bronzeEarly: "14:30",
  silverQF: "15:30",
  bronzeLate: "15:30",
  semis: "16:30",
  finals: "17:30",
};
export type GtTimeKey = keyof typeof GT_TIMES;

export const GT_TIME_LABELS: Record<GtTimeKey, string> = {
  r1a: "Swiss 1A",
  r1b: "Swiss 1B",
  r2a: "Swiss 2A (0-1)",
  r2b: "Swiss 2B (1-0)",
  r3a: "Swiss 3A (1-1)",
  r3b: "Swiss 3B (2-0)",
  playIn: "Silver play-in",
  pools: "First pool match",
  goldQF: "Gold quarterfinals",
  bronzeEarly: "Bronze QF B1, B3",
  silverQF: "Silver quarterfinals",
  bronzeLate: "Bronze QF B2, B4",
  semis: "Semifinals",
  finals: "Finals",
};

export interface GtOptions {
  divisionId: number;
  /** Six courts in order: Ct 1–4 run Swiss, Ct 5 Pool Y, Ct 6 Pool X. Default: the first six. */
  courtIds?: number[];
  times?: Partial<Record<GtTimeKey, string>>;
  /** Minutes between pool matches on a court. */
  poolEvery?: number;
  /** Re-draw Swiss pairs that would be rematches. */
  avoidRematches?: boolean;
  /** Replace an existing format in this division (only if nothing is scored). */
  replace?: boolean;
}

/**
 * The GT Classic day as a format plan (the same thing an organizer would build by hand in the
 * builder). Courts: [Ct1..Ct6]. Used by tests and the demo seed.
 */
export function gtClassicPlan(courtIds: number[], opts: { times?: Partial<Record<GtTimeKey, string>>; poolEvery?: number; avoidRematches?: boolean } = {}): FormatPlan {
  const T = { ...GT_TIMES, ...opts.times };
  const [c1, c2, c3, c4, c5, c6] = courtIds as [number, number, number, number, number, number];
  const P = "pools", SW = "swiss", PI = "playin", G = "gold", SI = "silver", BR = "bronze";
  const X = (place: number): Src => ({ kind: "place", block: P, pool: 0, place });
  const Y = (place: number): Src => ({ kind: "place", block: P, pool: 1, place });
  const S = (place: number): Src => ({ kind: "rank", block: SW, place });
  const best = (place: number, rank: number): Src => ({ kind: "bestOf", block: P, place, rank });
  const res = (block: string, match: string, result: "winner" | "loser"): Src => ({ kind: "result", block, match, result });
  // 8-line template keys: round 1 positions 0 = 1v8, 1 = 4v5, 2 = 2v7, 3 = 3v6.
  const qf = ["1-0", "1-1", "1-3", "1-2"]; // QF1..QF4 in the spec's order
  const pi = ["1-0", "1-2", "1-3", "1-1"]; // PI1 13v20, PI2 14v19, PI3 15v18, PI4 16v17
  const blocks: PlanBlock[] = [
    {
      id: P,
      kind: "pools",
      name: "Pool Play",
      teams: seedRange(17, 24),
      poolCount: 2,
      poolNames: ["Pool X", "Pool Y"],
      courtIds: [c6, c5],
      start: T.pools,
      every: opts.poolEvery ?? 45,
      order: [
        [1, 3, 2],
        [2, 4, 1],
        [1, 4, 3],
        [2, 3, 4],
        [1, 2, 3],
        [3, 4, 1],
      ],
      format: GT_FORMATS.pool,
      tiebreakers: ["matchWins", "pointDiff"],
      crossPool: ["matchWins", "setPct", "pointDiff"],
      minutes: opts.poolEvery ?? 45,
    },
    {
      id: SW,
      kind: "swiss",
      name: "Swiss",
      teams: seedRange(1, 16),
      format: GT_FORMATS.swiss,
      eliminateAtLosses: 2,
      avoidRematches: opts.avoidRematches ?? true,
      ranking: { mode: "tiers", tiebreakers: ["pointDiff", "setPct"], separateFinalOpponents: true },
      minutes: 60,
      rounds: [
        {
          pairing: "fold",
          format: null,
          waves: [
            { label: "1A", start: T.r1a, courtIds: [c4, c2, c1, c3], refs: { kind: "teams", teams: [8, 6, 4, 2].map((seed) => ({ kind: "seed", seed }) as Src) } },
            { label: "1B", start: T.r1b, courtIds: [c4, c2, c1, c3], refs: { kind: "wave", round: 1, wave: 0, result: "loser" } },
          ],
        },
        {
          pairing: "draw",
          format: null,
          waves: [
            { label: "2A", group: { wins: 0, losses: 1 }, start: T.r2a, courtIds: [c1, c2, c3, c4], refs: { kind: "wave", round: 1, wave: 0, result: "winner" } },
            { label: "2B", group: { wins: 1, losses: 0 }, start: T.r2b, courtIds: [c1, c2, c3, c4], refs: { kind: "wave", round: 2, wave: 0, result: "winner" } },
          ],
        },
        {
          pairing: "draw",
          format: GT_FORMATS.oneSet,
          minutes: 30,
          waves: [
            { label: "3A", group: { wins: 1, losses: 1 }, start: T.r3a, courtIds: [c1, c2, c3, c4], refs: { kind: "wave", round: 2, wave: 0, result: "loser" } },
            { label: "3B", group: { wins: 2, losses: 0 }, start: T.r3b, courtIds: [c2, c4], refs: { kind: "teams", teams: [X(4), Y(4)] } },
          ],
        },
      ],
    },
    {
      id: PI,
      kind: "bracket",
      name: "Silver Play-In",
      lines: [S(13), S(14), S(15), S(16), best(1, 1), best(1, 2), best(2, 1), best(2, 2)],
      thirdPlace: false,
      roundsToPlay: 1,
      format: GT_FORMATS.oneSet,
      minutes: 30,
      roundFormats: [],
      rounds: [{ start: T.playIn, courtIds: [] }],
      guard: null,
      matches: Object.fromEntries(
        pi.map((k, i) => [k, { label: `PI${i + 1}`, courtId: [c6, c5, c3, c1][i], ref: S(9 + i) }]),
      ),
    },
    {
      id: G,
      kind: "bracket",
      name: "Gold",
      lines: Array.from({ length: 8 }, (_, i) => S(i + 1)),
      thirdPlace: false,
      roundsToPlay: null,
      format: GT_FORMATS.bo3,
      roundFormats: [],
      rounds: [
        { start: T.goldQF, courtIds: [] },
        { start: T.semis, courtIds: [c3, c4] },
        { start: T.finals, courtIds: [c4] },
      ],
      guard: { lines: [5, 6], scope: "previous" },
      matches: {
        ...Object.fromEntries(qf.map((k, i) => [k, { label: `QF${i + 1}`, courtId: [c1, c2, c3, c4][i], ref: res(PI, pi[i]!, "winner") }])),
        "2-0": { ref: res(SI, qf[0]!, "loser") },
        "2-1": { ref: res(SI, qf[2]!, "loser") },
      },
    },
    {
      id: SI,
      kind: "bracket",
      name: "Silver",
      lines: [S(9), S(10), S(11), S(12), res(PI, pi[0]!, "winner"), res(PI, pi[1]!, "winner"), res(PI, pi[2]!, "winner"), res(PI, pi[3]!, "winner")],
      thirdPlace: false,
      roundsToPlay: null,
      format: GT_FORMATS.bo3,
      roundFormats: [GT_FORMATS.oneSetFrom4],
      rounds: [
        { start: T.silverQF, courtIds: [] },
        { start: T.semis, courtIds: [c1, c2] },
        { start: T.finals, courtIds: [c3] },
      ],
      guard: null,
      matches: {
        ...Object.fromEntries(qf.map((k, i) => [k, { label: `QF${i + 1}`, courtId: [c1, c2, c3, c4][i], ref: res(G, qf[i]!, "loser") }])),
        "2-0": { ref: res(SI, qf[1]!, "loser") },
        "2-1": { ref: res(SI, qf[3]!, "loser") },
      },
    },
    {
      id: BR,
      kind: "bracket",
      name: "Bronze",
      // Lines: 1 X3 · 2 X4 · 3 Y3 · 4 Y4 · 5 L(PI1) · 6 L(PI3) · 7 L(PI2) · 8 L(PI4)
      lines: [X(3), X(4), Y(3), Y(4), res(PI, pi[0]!, "loser"), res(PI, pi[2]!, "loser"), res(PI, pi[1]!, "loser"), res(PI, pi[3]!, "loser")],
      thirdPlace: false,
      roundsToPlay: null,
      format: GT_FORMATS.bo3,
      roundFormats: [GT_FORMATS.oneSetFrom4],
      rounds: [
        { start: T.bronzeEarly, courtIds: [] },
        { start: T.semis, courtIds: [c5, c6] },
        { start: T.finals, courtIds: [c5] },
      ],
      guard: { lines: [5, 6, 7, 8], scope: "pool" },
      matches: {
        // B1 (1v8) and B3 (3v6) early; B2 (4v5) and B4 (2v7) late.
        "1-0": { label: "B1", courtId: c5, ref: Y(4) },
        "1-3": { label: "B3", courtId: c6, ref: X(4) },
        "1-1": { label: "B2", courtId: c5, start: T.bronzeLate, ref: res(BR, "1-0", "loser") },
        "1-2": { label: "B4", courtId: c6, start: T.bronzeLate, ref: res(BR, "1-3", "loser") },
        "2-0": { ref: res(BR, "1-1", "loser") },
        "2-1": { ref: res(BR, "1-2", "loser") },
      },
    },
  ];
  return {
    version: 1,
    blocks,
    phases: [
      { id: "ph1", name: "Morning: Swiss round 1 + pools", items: [{ block: SW, round: 1 }, { block: P }] },
      { id: "ph2", name: "Swiss round 2", items: [{ block: SW, round: 2 }] },
      { id: "ph3", name: "Swiss round 3 + play-in", items: [{ block: SW, round: 3 }, { block: PI }] },
      { id: "ph4", name: "Playoffs", items: [{ block: G }, { block: SI }, { block: BR }] },
    ],
  };
}

/** Build the whole GT Classic day for one division. Needs 24 teams seeded 1–24. */
export async function createGtClassic(tx: Tx, tournamentId: number, opts: GtOptions) {
  const [div] = await tx.select().from(divisions).where(and(eq(divisions.id, opts.divisionId), eq(divisions.tournamentId, tournamentId)));
  if (!div) throw new ScheduleError("Division not found.");
  const allCourts = await courtsOf(tx, tournamentId);
  const courtIds = opts.courtIds?.length === 6 ? opts.courtIds : (div.courtIds.length >= 6 ? div.courtIds : allCourts.map((c) => c.id)).slice(0, 6);
  if (courtIds.length < 6) throw new ScheduleError("GT Classic uses 6 courts. Add courts first.");
  const mine = (await stagesOf(tx, tournamentId)).filter((s) => s.divisionId === div.id);
  if (mine.some((s) => s.type !== "pool") && !opts.replace) throw new ScheduleError("This division already has a schedule. Choose “replace” to start over.");
  const plan = gtClassicPlan(courtIds, opts);
  const out = await applyPlan(tx, tournamentId, div.id, plan);
  const swiss = (await stagesOf(tx, tournamentId)).find((s) => s.divisionId === div.id && s.type === "swiss")!;
  return { stages: out.stages, swissStageId: swiss.id };
}

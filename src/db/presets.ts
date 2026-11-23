// Ready-made formats. GT Classic: Swiss (seeds 1–16) and two pools (17–24) in the morning, then
// a Silver play-in and Gold/Silver/Bronze brackets. Everything it creates stays editable.
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Tx } from "./client";
import { divisions, matches, pools, poolTeams, stages, teams, tournaments } from "./schema";
import { ScheduleError } from "./schedule";
import { nextMatchNumber, propagateBrackets, stagesOf } from "./brackets";
import { clearDivisionFormat, courtsOf, createSlotBracket, localTime, placeScheduled, setWorkSource, startDrawSwiss, type Placement } from "./format";
import type { BracketSlot, MatchFormat, PoolStageConfig, SlotSource, SwissStageConfig } from "@/engine/types";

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

/** Build the whole GT Classic day for one division. Needs 24 teams seeded 1–24. */
export async function createGtClassic(tx: Tx, tournamentId: number, opts: GtOptions) {
  const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
  if (!t) throw new ScheduleError("Tournament not found.");
  const [div] = await tx.select().from(divisions).where(and(eq(divisions.id, opts.divisionId), eq(divisions.tournamentId, tournamentId)));
  if (!div) throw new ScheduleError("Division not found.");
  const times = { ...GT_TIMES, ...opts.times };
  const at = (k: GtTimeKey) => localTime(times[k], t.startDate, t.timezone);
  const every = opts.poolEvery ?? 45;

  const teamRows = await tx.select().from(teams).where(eq(teams.divisionId, div.id));
  const bySeed = new Map(teamRows.filter((x) => x.seed).map((x) => [x.seed!, x]));
  const missing = Array.from({ length: 24 }, (_, i) => i + 1).filter((s) => !bySeed.has(s));
  if (missing.length) throw new ScheduleError(`GT Classic needs teams seeded 1–24. Missing seed${missing.length > 1 ? "s" : ""} ${missing.join(", ")}.`);

  const allCourts = await courtsOf(tx, tournamentId);
  const courtIds = opts.courtIds?.length === 6 ? opts.courtIds : (div.courtIds.length >= 6 ? div.courtIds : allCourts.map((c) => c.id)).slice(0, 6);
  if (courtIds.length < 6) throw new ScheduleError("GT Classic uses 6 courts. Add courts first.");
  const [c1, c2, c3, c4, c5, c6] = courtIds as [number, number, number, number, number, number];

  const mine = (await stagesOf(tx, tournamentId)).filter((s) => s.divisionId === div.id);
  const poolStage = mine.find((s) => s.type === "pool");
  if (!poolStage) throw new ScheduleError("This division has no pool stage.");
  const hasMatches = mine.length
    ? (await tx.select({ id: matches.id }).from(matches).where(inArray(matches.stageId, mine.map((s) => s.id))).limit(1)).length > 0
    : false;
  if ((hasMatches || mine.some((s) => s.type !== "pool")) && !opts.replace) {
    throw new ScheduleError("This division already has a schedule. Choose “replace” to start over.");
  }
  await clearDivisionFormat(tx, tournamentId, div.id);

  // ---- Pools X and Y (seeds 17–24, snake) ----
  const poolCfg: PoolStageConfig = {
    roundRobin: "full",
    tiebreakers: ["matchWins", "pointDiff"],
    entrySeeds: { from: 17, to: 24 },
    order: [
      [1, 3, 2],
      [2, 4, 1],
      [1, 4, 3],
      [2, 3, 4],
      [1, 2, 3],
      [3, 4, 1],
    ],
    slotMinutes: every,
    crossPool: ["matchWins", "setPct", "pointDiff"],
  };
  await tx
    .update(stages)
    .set({ name: "Pool Play", matchFormat: GT_FORMATS.pool, config: poolCfg, startsAt: at("pools") })
    .where(eq(stages.id, poolStage.id));
  await tx.delete(pools).where(eq(pools.stageId, poolStage.id));
  const [px, py] = await tx
    .insert(pools)
    .values([
      { stageId: poolStage.id, name: "Pool X", sortOrder: 0 },
      { stageId: poolStage.id, name: "Pool Y", sortOrder: 1 },
    ])
    .returning();
  const xSeeds = [17, 20, 21, 24];
  const ySeeds = [18, 19, 22, 23];
  await tx.insert(poolTeams).values([
    ...xSeeds.map((s, i) => ({ poolId: px!.id, teamId: bySeed.get(s)!.id, position: i })),
    ...ySeeds.map((s, i) => ({ poolId: py!.id, teamId: bySeed.get(s)!.id, position: i })),
  ]);
  let num = await nextMatchNumber(tx, tournamentId);
  const poolPlacements: Placement[] = [];
  const firstPool = at("pools")!;
  for (const [pool, seeds, court] of [
    [px!, xSeeds, c6],
    [py!, ySeeds, c5],
  ] as const) {
    const id = (pos: number) => bySeed.get(seeds[pos - 1]!)!.id;
    for (let i = 0; i < poolCfg.order!.length; i++) {
      const [a, b, ref] = poolCfg.order![i]!;
      const [m] = await tx
        .insert(matches)
        .values({
          stageId: poolStage.id,
          poolId: pool.id,
          number: num++,
          round: i + 1,
          teamAId: id(a),
          teamBId: id(b),
          teamASource: { kind: "team" },
          teamBSource: { kind: "team" },
          workTeamId: ref ? id(ref) : null,
        })
        .returning({ id: matches.id });
      poolPlacements.push({ id: m!.id, courtId: court, notBefore: new Date(firstPool.getTime() + i * every * 60_000) });
    }
  }
  await placeScheduled(tx, tournamentId, poolPlacements);

  const sortBase = Math.max(0, ...mine.map((s) => s.sortOrder));
  const X = (place: number): BracketSlot => ({ kind: "place", poolId: px!.id, place });
  const Y = (place: number): BracketSlot => ({ kind: "place", poolId: py!.id, place });

  // ---- Swiss (seeds 1–16) ----
  const swissCfg: SwissStageConfig = {
    rounds: 3,
    tiebreakers: ["matchWins", "pointDiff", "setPct"],
    entry: Array.from({ length: 16 }, (_, i) => ({ kind: "seed", seed: i + 1 })),
    pairing: "draw",
    round1: "fold",
    eliminateAtLosses: 2,
    avoidRematches: opts.avoidRematches ?? true,
    roundConfigs: [
      {
        waves: [
          {
            label: "1A",
            schedule: { start: times.r1a, courtIds: [c4, c2, c1, c3] },
            refs: { kind: "slots", slots: [8, 6, 4, 2].map((seed) => ({ kind: "seed", seed })) },
          },
          { label: "1B", schedule: { start: times.r1b, courtIds: [c4, c2, c1, c3] }, refs: { kind: "wave", round: 1, wave: 0, result: "loser" } },
        ],
      },
      {
        waves: [
          { label: "2A", schedule: { start: times.r2a, courtIds: [c1, c2, c3, c4] }, refs: { kind: "wave", round: 1, wave: 0, result: "winner" } },
          { label: "2B", schedule: { start: times.r2b, courtIds: [c1, c2, c3, c4] }, refs: { kind: "wave", round: 2, wave: 0, result: "winner" } },
        ],
      },
      {
        format: GT_FORMATS.oneSet,
        waves: [
          { label: "3A", schedule: { start: times.r3a, courtIds: [c1, c2, c3, c4] }, refs: { kind: "wave", round: 2, wave: 0, result: "loser" } },
          { label: "3B", schedule: { start: times.r3b, courtIds: [c2, c4] }, refs: { kind: "slots", slots: [X(4), Y(4)] } },
        ],
      },
    ],
    ranking: { mode: "tiers", tiebreakers: ["pointDiff", "setPct"], separateFinalOpponents: true },
  };
  const [swiss] = await tx
    .insert(stages)
    .values({ divisionId: div.id, type: "swiss", name: "Swiss", sortOrder: sortBase + 1, matchFormat: GT_FORMATS.swiss, config: swissCfg, startsAt: at("r1a") })
    .returning();
  const S = (place: number): BracketSlot => ({ kind: "rank", place, stageId: swiss!.id });
  const best = (place: number, rank: number): BracketSlot => ({ kind: "bestOf", place, rank, stageId: poolStage.id });

  // ---- Silver play-in: 13v20, 14v19, 15v18, 16v17 ----
  const pi = await createSlotBracket(tx, tournamentId, {
    divisionId: div.id,
    name: "Silver Play-In",
    lines: [S(13), S(14), S(15), S(16), best(1, 1), best(1, 2), best(2, 1), best(2, 2)],
    format: GT_FORMATS.oneSet,
    roundsToPlay: 1,
    sourceStageId: swiss!.id,
    dependsOn: [poolStage.id],
    labels: { 1: ["PI1", "PI4", "PI2", "PI3"] },
  });
  const PI = [pi.matchAt(1, 0)!, pi.matchAt(1, 2)!, pi.matchAt(1, 3)!, pi.matchAt(1, 1)!]; // PI1..PI4
  const win = (id: number): BracketSlot => ({ kind: "result", matchId: id, result: "winner" });
  const lose = (id: number): BracketSlot => ({ kind: "result", matchId: id, result: "loser" });

  // ---- Gold: Swiss 1–8, swap 5/6 if a first round would be a Swiss rematch ----
  const gold = await createSlotBracket(tx, tournamentId, {
    divisionId: div.id,
    name: "Gold",
    lines: Array.from({ length: 8 }, (_, i) => S(i + 1)),
    format: GT_FORMATS.bo3,
    roundFormats: [GT_FORMATS.bo3, GT_FORMATS.bo3, GT_FORMATS.bo3],
    sourceStageId: swiss!.id,
    rematchGuard: { lines: [5, 6], scope: "previous" },
    labels: { 1: ["QF1", "QF2", "QF4", "QF3"] },
  });
  // ---- Silver: Swiss 9–12 + play-in winners ----
  const silver = await createSlotBracket(tx, tournamentId, {
    divisionId: div.id,
    name: "Silver",
    lines: [S(9), S(10), S(11), S(12), win(PI[0]!), win(PI[1]!), win(PI[2]!), win(PI[3]!)],
    format: GT_FORMATS.bo3,
    roundFormats: [GT_FORMATS.oneSetFrom4, GT_FORMATS.bo3, GT_FORMATS.bo3],
    sourceStageId: swiss!.id,
    dependsOn: [pi.stage.id],
    labels: { 1: ["QF1", "QF2", "QF4", "QF3"] },
  });
  // ---- Bronze: pool 3rd/4th + play-in losers, moved to avoid pool rematches ----
  // Lines: 1 X3 · 2 X4 · 3 Y3 · 4 Y4 · 5 L(PI1) · 6 L(PI3) · 7 L(PI2) · 8 L(PI4)
  const bronze = await createSlotBracket(tx, tournamentId, {
    divisionId: div.id,
    name: "Bronze",
    lines: [X(3), X(4), Y(3), Y(4), lose(PI[0]!), lose(PI[2]!), lose(PI[1]!), lose(PI[3]!)],
    format: GT_FORMATS.bo3,
    roundFormats: [GT_FORMATS.oneSetFrom4, GT_FORMATS.bo3, GT_FORMATS.bo3],
    sourceStageId: poolStage.id,
    dependsOn: [pi.stage.id],
    rematchGuard: { lines: [5, 6, 7, 8], scope: "pool" },
    labels: { 1: ["B1", "B2", "B4", "B3"] },
  });

  // QF positions in template order: pos0 = QF1 (1v8), pos1 = QF2 (4v5), pos3 = QF3 (3v6), pos2 = QF4 (2v7).
  const qf = (b: typeof gold) => [b.matchAt(1, 0)!, b.matchAt(1, 1)!, b.matchAt(1, 3)!, b.matchAt(1, 2)!];
  const [gq, sq, bq] = [qf(gold), qf(silver), qf(bronze)];
  const sf = (b: typeof gold) => [b.matchAt(2, 0)!, b.matchAt(2, 1)!];
  const fin = (b: typeof gold) => b.matchAt(3, 0)!;
  const ref = (slot: BracketSlot): SlotSource => ({ kind: "slot", slot });
  const L = (id: number): SlotSource => ({ kind: "loser", matchId: id });
  const W = (id: number): SlotSource => ({ kind: "winner", matchId: id });

  // ---- Refs (§7) ----
  for (let i = 0; i < 4; i++) {
    await setWorkSource(tx, PI[i]!, ref(S(9 + i))); // play-in: Swiss 9–12
    await setWorkSource(tx, gq[i]!, W(PI[i]!)); // Gold QF: play-in winners
    await setWorkSource(tx, sq[i]!, L(gq[i]!)); // Silver QF: Gold QF losers
  }
  await setWorkSource(tx, bq[0]!, ref(Y(4))); // B1 (early): team in B2
  await setWorkSource(tx, bq[2]!, ref(X(4))); // B3 (early): team in B4
  await setWorkSource(tx, bq[1]!, L(bq[0]!)); // B2: B1 loser
  await setWorkSource(tx, bq[3]!, L(bq[2]!)); // B4: B3 loser
  await setWorkSource(tx, sf(gold)[0]!, L(sq[0]!));
  await setWorkSource(tx, sf(gold)[1]!, L(sq[2]!));
  await setWorkSource(tx, sf(silver)[0]!, L(sq[1]!));
  await setWorkSource(tx, sf(silver)[1]!, L(sq[3]!));
  await setWorkSource(tx, sf(bronze)[0]!, L(bq[1]!));
  await setWorkSource(tx, sf(bronze)[1]!, L(bq[3]!));

  // ---- Courts and times (§8) ----
  const p = (id: number, courtId: number, k: GtTimeKey): Placement => ({ id, courtId, notBefore: at(k) });
  await placeScheduled(tx, tournamentId, [
    p(PI[0]!, c6, "playIn"),
    p(PI[1]!, c5, "playIn"),
    p(PI[2]!, c3, "playIn"),
    p(PI[3]!, c1, "playIn"),
    ...gq.map((id, i) => p(id, courtIds[i]!, "goldQF")),
    p(bq[0]!, c5, "bronzeEarly"),
    p(bq[2]!, c6, "bronzeEarly"),
    ...sq.map((id, i) => p(id, courtIds[i + 2]!, "silverQF")),
    p(bq[1]!, c1, "bronzeLate"),
    p(bq[3]!, c2, "bronzeLate"),
    p(sf(gold)[0]!, c3, "semis"),
    p(sf(gold)[1]!, c4, "semis"),
    p(sf(silver)[0]!, c1, "semis"),
    p(sf(silver)[1]!, c2, "semis"),
    p(sf(bronze)[0]!, c5, "semis"),
    p(sf(bronze)[1]!, c6, "semis"),
    p(fin(silver), c3, "finals"),
    p(fin(gold), c4, "finals"),
    p(fin(bronze), c5, "finals"),
  ]);

  // ---- Round 1 now (it only needs seeds) ----
  await startDrawSwiss(tx, tournamentId, swiss!.id);
  await propagateBrackets(tx, tournamentId);
  const stageRows = await tx.select().from(stages).where(eq(stages.divisionId, div.id)).orderBy(asc(stages.sortOrder));
  return { stages: stageRows.map((s) => s.name), swissStageId: swiss!.id };
}

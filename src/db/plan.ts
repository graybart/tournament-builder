// Build a division's format plan into stages, pools and matches.
import { and, asc, eq } from "drizzle-orm";
import type { Tx } from "./client";
import { divisions, matches, pools, poolTeams, stages, teams, tournaments } from "./schema";
import { ScheduleError, anyScored, recomputeEstimates, renumberMatches } from "./schedule";
import { nextMatchNumber, placeOnCourts, propagateBrackets, stagesOf } from "./brackets";
import { clearDivisionFormat, createSlotBracket, localTime, placeScheduled, setWorkSource, startDrawSwiss, type Placement } from "./format";
import {
  blockInputs,
  bracketMatches,
  buildOrder,
  checkPlan,
  poolNameOf,
  poolGroups,
  standardOrder,
  type FormatPlan,
  type Src,
} from "@/engine/plan";
import type { BracketSlot, PoolStageConfig, RefRule, SlotSource, SwissStageConfig } from "@/engine/types";

export async function savePlan(tx: Tx, tournamentId: number, divisionId: number, plan: FormatPlan) {
  await tx.update(divisions).set({ formatPlan: plan }).where(and(eq(divisions.id, divisionId), eq(divisions.tournamentId, tournamentId)));
}

/**
 * Replace the division's stages with what the plan describes. Refuses once any match has a score.
 * Swiss round 1 is drawn right away when its teams are known (seeds or fixed teams).
 */
export async function applyPlan(tx: Tx, tournamentId: number, divisionId: number, plan: FormatPlan) {
  const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
  const [div] = await tx.select().from(divisions).where(and(eq(divisions.id, divisionId), eq(divisions.tournamentId, tournamentId)));
  if (!t || !div) throw new ScheduleError("Division not found.");
  const teamRows = await tx.select().from(teams).where(eq(teams.divisionId, div.id));
  const seeds = teamRows.filter((x) => x.seed).length;
  const errors = checkPlan(plan, { seeds, teams: teamRows }).filter((i) => i.level === "error");
  if (errors.length) throw new ScheduleError(errors[0]!.message);
  if (plan.blocks.filter((b) => b.kind === "pools").length > 1) throw new ScheduleError("A division can have one pool play stage for now.");

  await clearDivisionFormat(tx, tournamentId, div.id);
  let poolStage = (await stagesOf(tx, tournamentId)).find((s) => s.divisionId === div.id && s.type === "pool");
  if (!poolStage) {
    [poolStage] = await tx
      .insert(stages)
      .values({ divisionId: div.id, type: "pool", name: "Pool Play", sortOrder: 0, matchFormat: { mode: "fixed_sets", sets: 2, targets: [25, 25], winBy: 2 }, config: { roundRobin: "full", tiebreakers: ["matchWins", "pointDiff"] } })
      .returning();
  }
  await tx.delete(pools).where(eq(pools.stageId, poolStage!.id));

  const bySeed = new Map(teamRows.filter((x) => x.seed).map((x) => [x.seed!, x.id]));
  const teamOf = (s: Src): number => {
    if (s.kind === "seed") {
      const id = bySeed.get(s.seed);
      if (!id) throw new ScheduleError(`No team has seed ${s.seed}. Set seeds on the Teams tab.`);
      return id;
    }
    if (s.kind === "team") return s.teamId;
    throw new ScheduleError("Only seeds or teams can go straight into pools.");
  };
  const stageOf = new Map<string, number>();
  const poolIdOf = new Map<string, number[]>();
  const matchOf = new Map<string, Map<string, number>>();
  const toSlot = (s: Src): BracketSlot => {
    switch (s.kind) {
      case "seed":
      case "team":
        return s;
      case "place": {
        const id = poolIdOf.get(s.block)?.[s.pool];
        if (!id) throw new ScheduleError("A line points at a pool that isn't built yet.");
        return { kind: "place", poolId: id, place: s.place };
      }
      case "bestOf":
        return { kind: "bestOf", place: s.place, rank: s.rank, stageId: stageOf.get(s.block)! };
      case "rank":
        return { kind: "rank", place: s.place, stageId: stageOf.get(s.block)! };
      case "result": {
        const id = matchOf.get(s.block)?.get(s.match);
        if (!id) throw new ScheduleError("A line points at a match that isn't built yet.");
        return { kind: "result", matchId: id, result: s.result };
      }
    }
  };
  const toRef = (s: Src): SlotSource => {
    const slot = toSlot(s);
    return slot.kind === "result" ? { kind: slot.result, matchId: slot.matchId } : { kind: "slot", slot };
  };
  const at = (hhmm: string | null | undefined) => localTime(hhmm, t.startDate, t.timezone);

  const placements: Placement[] = [];
  const unplaced: number[] = [];
  const swissToStart: number[] = [];
  let sort = 1;
  const order = buildOrder(plan);

  for (const b of order) {
    // Stages this one waits on for its teams. Refs don't count: a Swiss whose late wave is reffed
    // by pool teams doesn't wait for pool play to finish.
    const teamInputs = b.kind === "swiss" ? [...new Set(b.teams.flatMap((x) => ("block" in x ? [x.block] : [])))] : blockInputs(b, { buildDeps: true });
    const deps = teamInputs.map((id) => stageOf.get(id)).filter((x): x is number => !!x);
    if (b.kind === "pools") {
      const cfg: PoolStageConfig = {
        roundRobin: "full",
        tiebreakers: b.tiebreakers,
        crossPool: b.crossPool,
        order: b.order,
        slotMinutes: b.every,
        planBlock: b.id,
      };
      await tx.update(stages).set({ name: b.name, matchFormat: b.format, config: cfg, startsAt: at(b.start) }).where(eq(stages.id, poolStage!.id));
      stageOf.set(b.id, poolStage!.id);
      const all = b.teams.map(teamOf);
      const groups = poolGroups(b).map((g) => g.map((i) => all[i]!));
      const created = await tx
        .insert(pools)
        .values(groups.map((_, i) => ({ stageId: poolStage!.id, name: poolNameOf(b, i), sortOrder: i })))
        .returning();
      poolIdOf.set(b.id, created.map((p) => p.id));
      let num = await nextMatchNumber(tx, tournamentId);
      for (let i = 0; i < groups.length; i++) {
        const members = groups[i]!;
        await tx.insert(poolTeams).values(members.map((teamId, position) => ({ poolId: created[i]!.id, teamId, position })));
        const ord = b.order?.length && b.order.every((o) => o.every((x) => x === null || x <= members.length)) ? b.order : standardOrder(members.length);
        const first = at(b.start);
        for (let k = 0; k < ord.length; k++) {
          const [a, c, ref] = ord[k]!;
          const [m] = await tx
            .insert(matches)
            .values({
              stageId: poolStage!.id,
              poolId: created[i]!.id,
              number: num++,
              round: k + 1,
              teamAId: members[a - 1]!,
              teamBId: members[c - 1]!,
              teamASource: { kind: "team" },
              teamBSource: { kind: "team" },
              workTeamId: ref ? (members[ref - 1] ?? null) : null,
              minutes: b.minutes ?? null,
            })
            .returning({ id: matches.id });
          const court = b.courtIds.length ? b.courtIds[i % b.courtIds.length]! : null;
          const notBefore = first ? (b.every ? new Date(first.getTime() + k * b.every * 60_000) : k === 0 ? first : null) : null;
          if (court) placements.push({ id: m!.id, courtId: court, notBefore });
          else unplaced.push(m!.id);
        }
      }
    } else if (b.kind === "swiss") {
      const cfg: SwissStageConfig = {
        rounds: b.rounds.length,
        tiebreakers: ["matchWins", "pointDiff", "setPct"],
        entry: b.teams.map(toSlot),
        pairing: "draw",
        round1: b.rounds[0]?.pairing === "seeded" ? "standings" : "fold",
        eliminateAtLosses: b.eliminateAtLosses,
        avoidRematches: b.avoidRematches,
        ranking: b.ranking,
        dependsOn: deps,
        planBlock: b.id,
        matchMinutes: b.minutes ?? null,
        roundConfigs: b.rounds.map((r) => ({
          format: r.format,
          minutes: r.minutes ?? null,
          waves: r.waves.map((w) => ({
            label: w.label,
            schedule: { start: w.start, courtIds: w.courtIds },
            group: w.group ?? null,
            refs: (w.refs.kind === "teams"
              ? {
                  kind: "each",
                  refs: w.refs.teams.map((x) =>
                    !x ? null : x.kind === "swissMatch" ? { round: x.round, wave: x.wave, match: x.match, result: x.result } : { slot: toSlot(x) },
                  ),
                }
              : w.refs.kind === "wave"
                ? { kind: "wave", round: w.refs.round, wave: w.refs.wave, result: w.refs.result }
                : { kind: "none" }) satisfies RefRule,
          })),
        })),
      };
      const [st] = await tx
        .insert(stages)
        .values({ divisionId: div.id, type: "swiss", name: b.name, sortOrder: sort++, matchFormat: b.format, config: cfg, startsAt: at(b.rounds[0]?.waves[0]?.start) })
        .returning();
      stageOf.set(b.id, st!.id);
      if (b.teams.every((s) => s.kind === "seed" || s.kind === "team")) swissToStart.push(st!.id);
    } else {
      const created = await createSlotBracket(tx, tournamentId, {
        divisionId: div.id,
        name: b.name,
        lines: b.lines.map(toSlot),
        format: b.format,
        thirdPlace: b.thirdPlace,
        roundsToPlay: b.roundsToPlay,
        roundFormats: b.roundFormats,
        sourceStageId: deps[0] ?? poolStage!.id,
        dependsOn: deps.slice(1),
        rematchGuard: b.guard,
        planBlock: b.id,
      });
      await tx.update(stages).set({ sortOrder: sort++ }).where(eq(stages.id, created.stage.id));
      stageOf.set(b.id, created.stage.id);
      const pm = bracketMatches(b);
      const ids = new Map<string, number>();
      pm.forEach((m, i) => ids.set(m.key, created.matchIds[i]!));
      matchOf.set(b.id, ids);
      const indexInRound = new Map<number, number>();
      for (const m of pm) {
        const id = ids.get(m.key)!;
        const j = indexInRound.get(m.round) ?? 0;
        indexInRound.set(m.round, j + 1);
        const o = b.matches[m.key] ?? {};
        const r = b.rounds[m.round - 1];
        await tx.update(matches).set({ label: m.label, minutes: o.minutes ?? r?.minutes ?? b.minutes ?? null }).where(eq(matches.id, id));
        const court = o.courtId ?? (r?.courtIds.length ? r.courtIds[j % r.courtIds.length]! : null);
        const start = o.start !== undefined && o.start !== null ? o.start : (r?.start ?? null);
        if (court) placements.push({ id, courtId: court, notBefore: at(start) });
        else unplaced.push(id);
      }
    }
  }
  // Refs that point at other blocks' matches can only be set once everything exists.
  for (const b of order) {
    if (b.kind !== "bracket") continue;
    const ids = matchOf.get(b.id)!;
    for (const [key, o] of Object.entries(b.matches)) {
      const id = ids.get(key);
      if (!id || !o.ref) continue;
      await setWorkSource(tx, id, o.ref.kind === "none" ? null : toRef(o.ref as Src));
    }
  }
  await placeScheduled(tx, tournamentId, placements);
  await placeOnCourts(tx, tournamentId, unplaced);
  for (const id of swissToStart) await startDrawSwiss(tx, tournamentId, id);
  await propagateBrackets(tx, tournamentId);
  await tx.update(divisions).set({ formatPlan: plan, formatBuilt: plan }).where(eq(divisions.id, div.id));
  // Number the day in time order, holding numbers for Swiss rounds not drawn yet. Once play has
  // started, numbers people already know stay put.
  if (!(await anyScored(tx, tournamentId))) {
    await recomputeEstimates(tx, tournamentId);
    await renumberMatches(tx, tournamentId);
  }
  const built = await tx.select().from(stages).where(eq(stages.divisionId, div.id)).orderBy(asc(stages.sortOrder));
  return { stages: built.map((s) => s.name) };
}

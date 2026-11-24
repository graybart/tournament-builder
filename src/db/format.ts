// Flexible formats: resolving any bracket line source, record-group Swiss with draws, scheduled
// placement, and the rematch guard. Takes a transaction; no "server-only" so scripts can use it.
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Tx } from "./client";
import { bracketSeeds, courts, divisions, matches, pools, poolTeams, stages, teams, tournaments } from "./schema";
import { recomputeEstimates, refreshMovedFlags, ScheduleError } from "./schedule";
import { nextMatchNumber, placeOnCourts, poolResults, propagateBrackets, stageIn, stagesOf, swissStandings } from "./brackets";
import { buildBracket, outcome } from "@/engine/bracket";
import { guardLines } from "@/engine/guard";
import { seedFromPools, slotLabel } from "@/engine/seeding";
import { waveMatchRecords, type FormatPlan, type PlanSwiss } from "@/engine/plan";
import type { StandingRow } from "@/engine/standings";
import { swissPairings } from "@/engine/swiss";
import { waveOfGroups } from "@/engine/swissDraw";
import { alternateWaves, foldPairs, randomDraw, recordGroups, rng, separateFinalOpponent, tierOrder } from "@/engine/swissDraw";
import type {
  BracketSlot,
  BracketStageConfig,
  MatchFormat,
  PoolStageConfig,
  RefRule,
  SlotSource,
  SwissDraw,
  SwissStageConfig,
  TiebreakerKey,
} from "@/engine/types";
import { zonedToUtc } from "@/lib/time";

type Stage = typeof stages.$inferSelect;
type MatchRow = typeof matches.$inferSelect;

const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
};

// ---------- Swiss final order ----------

export interface SwissOrder {
  rows: StandingRow[];
  notes: Map<number, string>;
  complete: boolean;
}

/**
 * Final Swiss order for later stages. "tiers": wins×10 (+1 for the top group of the last round),
 * then tiebreakers, then the optional seed-1/seed-4 separation. Otherwise plain standings.
 */
export async function swissFinalOrder(tx: Tx, tournamentId: number, stage: Stage): Promise<SwissOrder> {
  const cfg = stage.config as SwissStageConfig;
  const rows = await swissStandings(tx, tournamentId, stage);
  const ms = await tx.select().from(matches).where(eq(matches.stageId, stage.id));
  const lastRound = Math.max(0, ...ms.map((m) => m.round));
  const complete = ms.length > 0 && ms.every((m) => m.status === "final") && lastRound >= cfg.rounds;
  const notes = new Map<number, string>();
  if (cfg.ranking?.mode !== "tiers") return { rows, notes, complete };

  // Wins before the last round → who played in the top group of that round.
  const winsBefore = new Map<number, number>();
  for (const m of ms) {
    if (m.round >= lastRound) continue;
    const o = outcome({ ...m, matchFormat: m.matchFormat }, stage.matchFormat);
    if (o) winsBefore.set(o.winner, (winsBefore.get(o.winner) ?? 0) + 1);
  }
  const last = ms.filter((m) => m.round === lastRound && m.teamAId && m.teamBId);
  const topWins = Math.max(-1, ...last.flatMap((m) => [winsBefore.get(m.teamAId!) ?? 0, winsBefore.get(m.teamBId!) ?? 0]));
  const inTop = new Set(last.filter((m) => (winsBefore.get(m.teamAId!) ?? 0) === topWins).flatMap((m) => [m.teamAId!, m.teamBId!]));
  const ordered = tierOrder(
    rows.map((row) => ({ row, topGroupLastRound: lastRound > 1 && inTop.has(row.teamId) })),
    cfg.ranking.tiebreakers ?? ["pointDiff", "setPct"],
  );
  let order = ordered.map((x) => x.teamId);
  for (const x of ordered) notes.set(x.teamId, x.note);
  if (cfg.ranking.separateFinalOpponents) {
    const lastOpp = (teamId: number) => {
      const m = last.find((x) => x.teamAId === teamId || x.teamBId === teamId);
      return m ? (m.teamAId === teamId ? m.teamBId : m.teamAId) : null;
    };
    const s = separateFinalOpponent(order, lastOpp);
    if (s.swapped) {
      order = s.order;
      notes.set(order[2]!, `${notes.get(order[2]!) ?? ""} — swapped with 3rd so the #1 seed's last opponent is in the other half`);
    }
  }
  const byId = new Map(rows.map((r) => [r.teamId, r]));
  return { rows: order.map((id, i) => ({ ...byId.get(id)!, rank: i + 1 })), notes, complete };
}

// ---------- resolving any line source ----------

export interface SlotContext {
  divisionId: number;
  /** Stage used by rank/bestOf slots that don't name one. */
  defaultStageId?: number | null;
}

export interface Resolved {
  teamId: number | null;
  label: string;
  note: string;
}

export interface Resolver {
  resolve(slot: BracketSlot, ctx: SlotContext): Resolved;
  label(slot: BracketSlot, ctx?: Partial<SlotContext>): string;
  /** All matches of these stages are final (and Swiss has all its rounds). */
  complete(stageIds: number[]): boolean;
  /** Whether the team a source points at is settled (its results are final), not just projected. */
  decided(slot: BracketSlot, ctx: SlotContext): boolean;
  stages: Stage[];
  matches: MatchRow[];
}

const CROSS_POOL_DEFAULT: TiebreakerKey[] = ["matchWinPct", "setPct", "pointDiff"];

const metric = (k: TiebreakerKey, r: StandingRow) => {
  const v = k === "matchWins" ? r.wins : k === "headToHead" ? 0 : (r[k] as number);
  return Number.isFinite(v) ? v : 1e9;
};

/** Everything needed to say who fills any line right now. Build once per pass. */
export async function buildResolver(tx: Tx, tournamentId: number): Promise<Resolver> {
  const all = await stagesOf(tx, tournamentId);
  const ids = all.map((s) => s.id);
  const ms = ids.length ? await tx.select().from(matches).where(inArray(matches.stageId, ids)) : [];
  const teamRows = await tx.select().from(teams).where(eq(teams.tournamentId, tournamentId));
  const teamName = new Map(teamRows.map((t) => [t.id, t.name]));
  const stageById = new Map(all.map((s) => [s.id, s]));
  const matchById = new Map(ms.map((m) => [m.id, m]));

  const poolData = new Map<number, Awaited<ReturnType<typeof poolResults>>>();
  const poolStageOf = new Map<number, number>();
  const poolName = new Map<number, string>();
  const swissData = new Map<number, SwissOrder>();
  for (const s of all) {
    if (s.type === "pool") {
      const pr = await poolResults(tx, tournamentId, s);
      poolData.set(s.id, pr);
      for (const p of pr.results) {
        poolStageOf.set(p.poolId, s.id);
        poolName.set(p.poolId, p.poolName);
      }
    } else if (s.type === "swiss") {
      swissData.set(s.id, await swissFinalOrder(tx, tournamentId, s));
    }
  }

  const matchLabel = (id: number) => {
    const m = matchById.get(id);
    return m ? (m.label ?? `M${m.number}`) : "?";
  };
  const names = {
    stageName: (id: number) => stageById.get(id)?.name ?? "?",
    matchLabel,
    teamName: (id: number) => teamName.get(id) ?? "?",
  };
  const stageFor = (slot: { stageId?: number }, ctx: Partial<SlotContext>) => slot.stageId ?? ctx.defaultStageId ?? null;

  const label = (slot: BracketSlot, ctx: Partial<SlotContext> = {}) => {
    const sid = slot.kind === "rank" || slot.kind === "bestOf" ? stageFor(slot, ctx) : null;
    const sname = sid ? (stageById.get(sid)?.name ?? "Swiss") : "Swiss";
    if (slot.kind === "bestOf") {
      const pd = sid ? poolData.get(sid) : null;
      const n = pd?.results.length ?? 0;
      // With two pools, "Best 1st #1" reads better as "Top 1st".
      return n === 2 ? `${slot.rank === 1 ? "Better" : "Other"} ${ordinal(slot.place)}` : `Best ${ordinal(slot.place)} #${slot.rank}`;
    }
    return slotLabel(slot, (id) => poolName.get(id) ?? "?", sname, names);
  };

  const bestOfCache = new Map<string, { teamId: number; note: string }[]>();
  const bestOf = (stageId: number, place: number) => {
    const k = `${stageId}:${place}`;
    if (!bestOfCache.has(k)) {
      const pd = poolData.get(stageId);
      const cfg = stageById.get(stageId)?.config as PoolStageConfig | undefined;
      if (!pd) bestOfCache.set(k, []);
      else if (cfg?.crossPool?.length) {
        const keys = cfg.crossPool;
        const rows = pd.results
          .map((p) => ({ p, row: p.rows[place - 1] }))
          .filter((x): x is { p: (typeof pd.results)[number]; row: StandingRow } => !!x.row)
          .sort((x, y) => {
            for (const key of keys) {
              const d = metric(key, y.row) - metric(key, x.row);
              if (d) return d;
            }
            return 0;
          });
        bestOfCache.set(
          k,
          rows.map(({ p, row }) => ({
            teamId: row.teamId,
            note: `${ordinal(place)} ${p.poolName}: ${row.wins}-${row.losses}, sets ${row.setsWon}-${row.setsLost}, pt diff ${row.pointDiff > 0 ? "+" : ""}${row.pointDiff}`,
          })),
        );
      } else {
        bestOfCache.set(k, seedFromPools(pd.results, { from: place, to: place }).map((s) => ({ teamId: s.teamId, note: s.note })));
      }
    }
    return bestOfCache.get(k)!;
  };

  const resolve = (slot: BracketSlot, ctx: SlotContext): Resolved => {
    const l = label(slot, ctx);
    const none = (why = "not decided") => ({ teamId: null, label: l, note: `${l} — ${why}` });
    switch (slot.kind) {
      case "team":
        return { teamId: slot.teamId, label: l, note: l };
      case "seed": {
        const t = teamRows.find((x) => x.divisionId === ctx.divisionId && x.seed === slot.seed);
        return t ? { teamId: t.id, label: l, note: `Division seed ${slot.seed}` } : none("no team has this seed");
      }
      case "place": {
        const sid = poolStageOf.get(slot.poolId);
        const row = sid ? poolData.get(sid)?.results.find((p) => p.poolId === slot.poolId)?.rows[slot.place - 1] : undefined;
        if (!row) return none();
        return { teamId: row.teamId, label: l, note: `${l}: ${row.wins}-${row.losses}, pt diff ${row.pointDiff > 0 ? "+" : ""}${row.pointDiff}` };
      }
      case "bestOf": {
        const sid = stageFor(slot, ctx);
        const hit = sid ? bestOf(sid, slot.place)[slot.rank - 1] : undefined;
        return hit ? { teamId: hit.teamId, label: l, note: `${l}: ${hit.note}` } : none();
      }
      case "rank": {
        const sid = stageFor(slot, ctx);
        const sw = sid ? swissData.get(sid) : undefined;
        const row = sw?.rows[slot.place - 1];
        if (!row) return none();
        const extra = sw!.notes.get(row.teamId);
        return { teamId: row.teamId, label: l, note: `${l}: ${extra ?? `${row.wins}-${row.losses}`}` };
      }
      case "result": {
        const m = matchById.get(slot.matchId);
        if (!m) return none("match not found");
        const o = outcome(m, stageById.get(m.stageId)?.matchFormat ?? m.matchFormat!);
        if (!o) return none("not played yet");
        return { teamId: slot.result === "winner" ? o.winner : o.loser, label: l, note: l };
      }
    }
  };

  const complete = (stageIds: number[]) =>
    stageIds.every((id) => {
      const s = stageById.get(id);
      if (!s) return true;
      if (s.type === "pool") return poolData.get(id)?.complete ?? false;
      if (s.type === "swiss") return swissData.get(id)?.complete ?? false;
      const own = ms.filter((m) => m.stageId === id);
      return own.length > 0 && own.every((m) => m.status === "final");
    });

  const decided = (slot: BracketSlot, ctx: SlotContext): boolean => {
    switch (slot.kind) {
      case "seed":
      case "team":
        return true;
      case "result":
        return matchById.get(slot.matchId)?.status === "final";
      case "place": {
        const own = ms.filter((m) => m.poolId === slot.poolId);
        return own.length > 0 && own.every((m) => m.status === "final");
      }
      case "bestOf": {
        const sid = stageFor(slot, ctx);
        return sid ? complete([sid]) : false;
      }
      case "rank": {
        const sid = stageFor(slot, ctx);
        if (!sid) return false;
        if (complete([sid])) return true;
        // With elimination, the bottom places are the teams knocked out first.
        const st = stageById.get(sid);
        const cfg = st?.config as SwissStageConfig | undefined;
        const L = cfg?.eliminateAtLosses ?? 0;
        const n = cfg?.entry?.length ?? 0;
        const bottom = L > 0 && cfg?.pairing === "draw" && (cfg?.rounds ?? 0) > L ? Math.floor(n / 2 ** L) : 0;
        if (!bottom || slot.place <= n - bottom) return false;
        const early = ms.filter((m) => m.stageId === sid && m.round <= L);
        return early.length > 0 && Math.max(...early.map((m) => m.round)) >= L && early.every((m) => m.status === "final");
      }
    }
  };

  return { resolve, label, complete, decided, stages: all, matches: ms };
}

/** Stages a bracket's lines come from. */
export function bracketDeps(cfg: BracketStageConfig): number[] {
  return [...(cfg.sourceStageId ? [cfg.sourceStageId] : []), ...(cfg.dependsOn ?? [])];
}

/**
 * Apply a bracket's rematch guard to resolved lines: move teams among the guarded lines (fewest
 * moves) so no first-round pair has met before / shares a pool.
 */
export async function guardSeeds<T extends { teamId: number | null; label: string; note: string }>(
  tx: Tx,
  bracket: Stage,
  seeds: T[],
  r: Resolver,
): Promise<T[]> {
  const cfg = bracket.config as BracketStageConfig;
  if (!cfg.rematchGuard?.lines.length) return seeds;
  const own = r.matches.filter((m) => m.stageId === bracket.id && m.round === 1);
  const pairs = own
    .map((m) => [m.teamASource, m.teamBSource] as const)
    .filter((p): p is readonly [{ kind: "seed"; seed: number }, { kind: "seed"; seed: number }] => p[0]?.kind === "seed" && p[1]?.kind === "seed")
    .map(([a, b]) => [a.seed, b.seed] as [number, number]);
  let conflict: (a: number, b: number) => boolean;
  if (cfg.rematchGuard.scope === "pool") {
    const divPoolStages = r.stages.filter((s) => s.divisionId === bracket.divisionId && s.type === "pool").map((s) => s.id);
    const poolRows = divPoolStages.length ? await tx.select().from(pools).where(inArray(pools.stageId, divPoolStages)) : [];
    const members = poolRows.length ? await tx.select().from(poolTeams).where(inArray(poolTeams.poolId, poolRows.map((p) => p.id))) : [];
    const poolOf = new Map(members.map((m) => [m.teamId, m.poolId]));
    conflict = (a, b) => poolOf.has(a) && poolOf.get(a) === poolOf.get(b);
  } else {
    const divStages = new Set(r.stages.filter((s) => s.divisionId === bracket.divisionId && s.id !== bracket.id).map((s) => s.id));
    const met = new Set(
      r.matches
        .filter((m) => divStages.has(m.stageId) && m.teamAId && m.teamBId)
        .map((m) => (m.teamAId! < m.teamBId! ? `${m.teamAId}-${m.teamBId}` : `${m.teamBId}-${m.teamAId}`)),
    );
    conflict = (a, b) => met.has(a < b ? `${a}-${b}` : `${b}-${a}`);
  }
  const g = guardLines(seeds.map((s) => s.teamId), pairs, cfg.rematchGuard.lines, conflict);
  if (!g.moved) return seeds;
  const byTeam = new Map(seeds.filter((s) => s.teamId !== null).map((s) => [s.teamId!, s]));
  return seeds.map((s, i) => {
    const t = g.teams[i] ?? null;
    if (t === s.teamId || t === null) return s;
    const from = byTeam.get(t)!;
    return { ...s, teamId: t, label: from.label, note: `${from.note} — moved to line ${i + 1} to avoid a rematch` };
  });
}

// ---------- scheduled placement ----------

export interface Placement {
  id: number;
  courtId: number;
  notBefore: Date | null;
}

/**
 * Put new matches on given courts, pinned to start no earlier than `notBefore`. Each goes into
 * its court's queue before the first not-yet-started match that is pinned later than it.
 */
export async function placeScheduled(tx: Tx, tournamentId: number, items: Placement[]) {
  if (!items.length) return;
  const ids = (await stagesOf(tx, tournamentId)).map((s) => s.id);
  const rows = await tx.select().from(matches).where(inArray(matches.stageId, ids));
  const fresh = new Set(items.map((i) => i.id));
  const pin = new Map(items.map((i) => [i.id, i.notBefore]));
  for (const it of items) await tx.update(matches).set({ notBefore: it.notBefore }).where(eq(matches.id, it.id));
  const courtIds = [...new Set(items.map((i) => i.courtId))];
  for (const cid of courtIds) {
    for (const field of ["live", "planned"] as const) {
      const onCourt = (m: MatchRow) => (field === "live" ? m.courtId : m.plannedCourtId) === cid && !fresh.has(m.id);
      const order = (m: MatchRow) => (field === "live" ? m.queueOrder : m.plannedQueueOrder) ?? 0;
      const q = rows.filter(onCourt).sort((a, b) => order(a) - order(b)).map((m) => m.id);
      const nb = (id: number) => (pin.has(id) ? pin.get(id)! : (rows.find((m) => m.id === id)?.notBefore ?? null));
      for (const it of items.filter((i) => i.courtId === cid)) {
        const t = it.notBefore?.getTime() ?? Infinity;
        const idx = q.findIndex((id) => {
          const m = rows.find((x) => x.id === id);
          if (m && m.status !== "scheduled") return false;
          const other = nb(id);
          return other !== null && other.getTime() > t;
        });
        q.splice(idx < 0 ? q.length : idx, 0, it.id);
      }
      for (let i = 0; i < q.length; i++) {
        await tx
          .update(matches)
          .set(field === "live" ? { courtId: cid, queueOrder: i } : { plannedCourtId: cid, plannedQueueOrder: i })
          .where(eq(matches.id, q[i]!));
      }
    }
  }
  await refreshMovedFlags(tx, tournamentId);
  await recomputeEstimates(tx, tournamentId);
}

async function tournamentOf(tx: Tx, tournamentId: number) {
  const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
  if (!t) throw new ScheduleError("Tournament not found.");
  return t;
}

/** "HH:MM" or "YYYY-MM-DDTHH:MM" (tournament local time) → instant. */
export function localTime(value: string | null | undefined, day: string, tz: string): Date | null {
  if (!value) return null;
  return zonedToUtc(value.includes("T") ? value : `${day}T${value}`, tz);
}

// ---------- record-group Swiss ----------

async function swissMatches(tx: Tx, stageId: number) {
  return tx.select().from(matches).where(eq(matches.stageId, stageId)).orderBy(asc(matches.round), asc(matches.bracketPos), asc(matches.id));
}

/** Write a Swiss stage's entry lines (e.g. division seeds 1–16) as its seed rows. */
export async function writeSwissEntry(tx: Tx, tournamentId: number, stage: Stage) {
  const cfg = stage.config as SwissStageConfig;
  if (!cfg.entry?.length) return;
  const r = await buildResolver(tx, tournamentId);
  const rows = cfg.entry.map((slot, i) => ({ seed: i + 1, ...r.resolve(slot, { divisionId: stage.divisionId }) }));
  await tx.delete(bracketSeeds).where(eq(bracketSeeds.stageId, stage.id));
  await tx.insert(bracketSeeds).values(
    rows.map((x, i) => ({ stageId: stage.id, seed: x.seed, teamId: x.teamId, label: x.label, note: x.note, slot: cfg.entry![i]!, source: "auto" as const })),
  );
  const missing = rows.filter((x) => x.teamId === null);
  if (missing.length) throw new ScheduleError(`No team for ${missing.map((m) => m.label).join(", ")}. Set division seeds first.`);
}

/** Records (W-L) of every Swiss team from final matches. */
async function swissRecords(tx: Tx, tournamentId: number, stage: Stage) {
  const rows = await swissStandings(tx, tournamentId, stage);
  return rows.map((r) => ({ teamId: r.teamId, wins: r.wins, losses: r.losses }));
}

/**
 * Insert one Swiss round's matches, wave by wave, with labels, round format, refs, and courts/times
 * from the round's wave schedule (or the general scheduler when no courts are given).
 */
async function insertSwissRound(tx: Tx, tournamentId: number, stage: Stage, round: number, waves: [number, number][][]) {
  const cfg = stage.config as SwissStageConfig;
  const rc = cfg.roundConfigs?.[round - 1];
  const t = await tournamentOf(tx, tournamentId);
  const existing = await swissMatches(tx, stage.id);
  let num = await nextMatchNumber(tx, tournamentId);
  let pos = 0;
  const scheduled: Placement[] = [];
  const unscheduled: number[] = [];
  const insertedByWave: number[][] = [];
  for (let w = 0; w < waves.length; w++) {
    const wave = rc?.waves?.[w];
    const ids: number[] = [];
    for (let i = 0; i < waves[w]!.length; i++) {
      const [a, b] = waves[w]![i]!;
      const work = refSource(wave?.refs, i, (r, wi) => {
        if (r === round) return insertedByWave[wi] ?? [];
        const lbl = cfg.roundConfigs?.[r - 1]?.waves?.[wi]?.label;
        return existing.filter((m) => m.round === r && (lbl ? m.label === lbl : true)).map((m) => m.id);
      });
      const [m] = await tx
        .insert(matches)
        .values({
          stageId: stage.id,
          number: cfg.reservedNumbers?.[`${round}:${w}`]?.[i] ?? num++,
          round,
          bracketPos: pos++,
          label: wave?.label ?? null,
          matchFormat: rc?.format ?? null,
          minutes: rc?.minutes ?? cfg.matchMinutes ?? null,
          teamAId: a,
          teamBId: b,
          teamASource: { kind: "team" },
          teamBSource: { kind: "team" },
          workSource: work,
        })
        .returning({ id: matches.id });
      ids.push(m!.id);
      const courtsOf = wave?.schedule?.courtIds ?? [];
      if (courtsOf.length) {
        scheduled.push({ id: m!.id, courtId: courtsOf[i % courtsOf.length]!, notBefore: localTime(wave?.schedule?.start, t.startDate, t.timezone) });
      } else unscheduled.push(m!.id);
    }
    insertedByWave.push(ids);
  }
  await placeScheduled(tx, tournamentId, scheduled);
  await placeOnCourts(tx, tournamentId, unscheduled);
  return insertedByWave.flat().length;
}

function refSource(rule: RefRule | undefined, i: number, waveMatches: (round: number, wave: number) => number[]): SlotSource | null {
  if (!rule || rule.kind === "none") return null;
  if (rule.kind === "slots") {
    const s = rule.slots[i];
    return s ? { kind: "slot", slot: s } : null;
  }
  if (rule.kind === "each") {
    const r = rule.refs[i];
    if (!r) return null;
    if ("slot" in r) return { kind: "slot", slot: r.slot };
    const id = waveMatches(r.round, r.wave)[r.match - 1];
    return id ? { kind: r.result, matchId: id } : null;
  }
  const id = waveMatches(rule.round, rule.wave)[i];
  return id ? { kind: rule.result, matchId: id } : null;
}

/** Round 1 of a draw-based Swiss: fold (or standings) pairs split into waves. */
export async function startDrawSwiss(tx: Tx, tournamentId: number, stageId: number) {
  const s = await stageIn(tx, tournamentId, stageId);
  if (s.type !== "swiss") throw new ScheduleError("Not a Swiss stage.");
  const cfg = s.config as SwissStageConfig;
  if ((await swissMatches(tx, s.id)).length) throw new ScheduleError("Round 1 already exists.");
  await writeSwissEntry(tx, tournamentId, s);
  const seeds = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, s.id)).orderBy(asc(bracketSeeds.seed));
  const ordered = seeds.map((x) => x.teamId!).filter(Boolean);
  const pairs = cfg.round1 === "fold" ? foldPairs(ordered) : swissPairings(ordered, [], []).pairs;
  const waveCount = cfg.roundConfigs?.[0]?.waves?.length ?? 1;
  const n = await insertSwissRound(tx, tournamentId, s, 1, alternateWaves(pairs, waveCount));
  await propagateBrackets(tx, tournamentId);
  return n;
}

/** Draft the next round's draw: random pairs within each W-L group, avoiding rematches. */
export async function proposeDraw(
  tx: Tx,
  tournamentId: number,
  stageId: number,
  opts: { seed?: number; groupIndex?: number; force?: boolean } = {},
): Promise<SwissDraw> {
  const s = await stageIn(tx, tournamentId, stageId);
  const cfg = s.config as SwissStageConfig;
  const ms = await swissMatches(tx, s.id);
  const lastRound = Math.max(0, ...ms.map((m) => m.round));
  if (!lastRound) throw new ScheduleError("Start round 1 first.");
  if (lastRound >= cfg.rounds) throw new ScheduleError(`All ${cfg.rounds} rounds are scheduled.`);
  const open = ms.filter((m) => m.status !== "final");
  if (open.length && !opts.force) throw new ScheduleError(`${open.length} match(es) of round ${lastRound} aren't final yet.`);
  const rand = rng(opts.seed ?? Date.now());
  const played = ms.filter((m) => m.teamAId && m.teamBId).map((m) => [m.teamAId!, m.teamBId!] as [number, number]);
  const avoid = cfg.avoidRematches ?? true;

  if (opts.groupIndex !== undefined && cfg.pendingDraw?.round === lastRound + 1) {
    const draw = structuredClone(cfg.pendingDraw);
    const g = draw.groups[opts.groupIndex];
    if (!g) throw new ScheduleError("Group not found.");
    const d = randomDraw(g.teamIds, played, rand, avoid);
    g.pairs = d.pairs;
    g.rematches = d.rematches;
    await tx.update(stages).set({ config: { ...cfg, pendingDraw: draw } }).where(eq(stages.id, s.id));
    return draw;
  }

  const { groups, bye } = recordGroups(await swissRecords(tx, tournamentId, s), cfg.eliminateAtLosses);
  const draw: SwissDraw = {
    round: lastRound + 1,
    bye,
    groups: groups.map((g) => {
      const d = randomDraw(g.teamIds, played, rand, avoid);
      return { wins: g.wins, losses: g.losses, teamIds: g.teamIds, pairs: d.pairs, rematches: d.rematches };
    }),
  };
  await tx.update(stages).set({ config: { ...cfg, pendingDraw: draw } }).where(eq(stages.id, s.id));
  return draw;
}

/** Replace the pending draw's pairs (typing in the physical draw). */
export async function setDrawPairs(tx: Tx, tournamentId: number, stageId: number, groupIndex: number, pairs: [number, number][]) {
  const s = await stageIn(tx, tournamentId, stageId);
  const cfg = s.config as SwissStageConfig;
  const draw = cfg.pendingDraw;
  const g = draw?.groups[groupIndex];
  if (!draw || !g) throw new ScheduleError("No draw in progress.");
  const used = pairs.flat();
  const want = [...g.teamIds].sort((a, b) => a - b);
  if (used.length !== want.length || [...used].sort((a, b) => a - b).some((x, i) => x !== want[i])) {
    throw new ScheduleError("Every team in the group must be drawn exactly once.");
  }
  if (pairs.some(([a, b]) => a === b)) throw new ScheduleError("A team can't play itself.");
  const ms = await swissMatches(tx, s.id);
  const met = new Set(ms.filter((m) => m.teamAId && m.teamBId).map((m) => [m.teamAId!, m.teamBId!].sort((a, b) => a - b).join("-")));
  const next = structuredClone(draw);
  next.groups[groupIndex] = { ...g, pairs, rematches: pairs.filter((p) => met.has([...p].sort((a, b) => a - b).join("-"))).length };
  await tx.update(stages).set({ config: { ...cfg, pendingDraw: next } }).where(eq(stages.id, s.id));
  return next;
}

export async function discardDraw(tx: Tx, tournamentId: number, stageId: number) {
  const s = await stageIn(tx, tournamentId, stageId);
  await tx.update(stages).set({ config: { ...(s.config as SwissStageConfig), pendingDraw: null } }).where(eq(stages.id, s.id));
}

/** Turn the pending draw into matches (one wave per record group, fewest wins first). */
export async function publishDraw(tx: Tx, tournamentId: number, stageId: number) {
  const s = await stageIn(tx, tournamentId, stageId);
  const cfg = s.config as SwissStageConfig;
  const draw = cfg.pendingDraw;
  if (!draw) throw new ScheduleError("No draw to publish.");
  const ms = await swissMatches(tx, s.id);
  if (Math.max(0, ...ms.map((m) => m.round)) + 1 !== draw.round) throw new ScheduleError("The draw is out of date. Draw again.");
  const waves: [number, number][][] = [];
  waveOfGroups(cfg.roundConfigs?.[draw.round - 1]?.waves ?? [], draw.groups).forEach((w, i) => (waves[w] ??= []).push(...draw.groups[i]!.pairs));
  for (let w = 0; w < waves.length; w++) waves[w] ??= [];
  const byes = [...(cfg.byes ?? [])];
  byes[draw.round - 1] = draw.bye;
  await tx.update(stages).set({ config: { ...cfg, pendingDraw: null, byes } }).where(eq(stages.id, s.id));
  const fresh = await stageIn(tx, tournamentId, stageId);
  const n = await insertSwissRound(tx, tournamentId, fresh, draw.round, waves);
  await propagateBrackets(tx, tournamentId);
  return { round: draw.round, matches: n };
}

// ---------- slot brackets ----------

export interface SlotBracketInput {
  divisionId: number;
  name: string;
  lines: BracketSlot[];
  format: MatchFormat;
  thirdPlace?: boolean;
  roundsToPlay?: number | null;
  roundFormats?: (MatchFormat | null)[];
  sourceStageId: number;
  dependsOn?: number[];
  rematchGuard?: BracketStageConfig["rematchGuard"];
  planBlock?: string;
  /** Optional labels for first-round matches by template position (e.g. ["PI1", "PI4", "PI2", "PI3"]). */
  labels?: Record<number, string[]>;
}

/** A bracket whose lines can come from anywhere (seeds, places, Swiss ranks, play-in results…). */
export async function createSlotBracket(tx: Tx, tournamentId: number, input: SlotBracketInput) {
  const all = await stagesOf(tx, tournamentId);
  const n = input.lines.length;
  if (n < 2) throw new ScheduleError("A bracket needs at least 2 lines.");
  const config: BracketStageConfig = {
    thirdPlace: !!input.thirdPlace,
    entry: { from: 1, to: n },
    sourceStageId: input.sourceStageId,
    seeding: "fixed",
    roundsToPlay: input.roundsToPlay ?? null,
    roundFormats: input.roundFormats ?? null,
    rematchGuard: input.rematchGuard ?? null,
    dependsOn: input.dependsOn ?? null,
    ...(input.planBlock ? { planBlock: input.planBlock } : {}),
  };
  const [stage] = await tx
    .insert(stages)
    .values({
      divisionId: input.divisionId,
      type: "bracket",
      name: input.name,
      sortOrder: Math.max(0, ...all.map((s) => s.sortOrder)) + 1,
      matchFormat: input.format,
      config,
    })
    .returning();
  const template = buildBracket(n, { thirdPlace: !!input.thirdPlace }).filter((m) => !input.roundsToPlay || m.round <= input.roundsToPlay);
  const ordered = template.slice().sort((a, b) => a.round - b.round || Number(!a.thirdPlace) - Number(!b.thirdPlace) || a.pos - b.pos);
  let num = await nextMatchNumber(tx, tournamentId);
  const inserted = await tx
    .insert(matches)
    .values(
      ordered.map((m) => ({
        stageId: stage!.id,
        number: num++,
        round: m.round,
        bracketPos: m.thirdPlace ? 1 : m.pos,
        matchFormat: input.roundFormats?.[m.round - 1] ?? null,
        label: input.labels?.[m.round]?.[m.pos] ?? null,
      })),
    )
    .returning({ id: matches.id });
  const idOf = new Map(ordered.map((m, i) => [m.key, inserted[i]!.id]));
  const toSlot = (s: (typeof template)[number]["a"] | null): SlotSource | null =>
    !s ? null : s.kind === "seed" ? s : idOf.has(s.key) ? { kind: s.kind, matchId: idOf.get(s.key)! } : null;
  for (const m of ordered) {
    await tx
      .update(matches)
      .set({ teamASource: toSlot(m.a), teamBSource: toSlot(m.b), workSource: toSlot(m.work) })
      .where(eq(matches.id, idOf.get(m.key)!));
  }
  const r = await buildResolver(tx, tournamentId);
  await tx.insert(bracketSeeds).values(
    input.lines.map((slot, i) => ({
      stageId: stage!.id,
      seed: i + 1,
      slot,
      label: r.label(slot, { divisionId: input.divisionId, defaultStageId: input.sourceStageId }),
    })),
  );
  /** Match id by round and template position. */
  const at = (round: number, pos: number) => ordered.findIndex((m) => m.round === round && m.pos === pos && !m.thirdPlace);
  const matchAt = (round: number, pos: number) => {
    const i = at(round, pos);
    return i < 0 ? null : inserted[i]!.id;
  };
  return { stage: stage!, matchIds: inserted.map((x) => x.id), matchAt };
}

/** Set (or clear) who refs a match; pins nothing, so the source keeps resolving. */
export async function setWorkSource(tx: Tx, matchId: number, src: SlotSource | null) {
  await tx.update(matches).set({ workSource: src, workTeamId: null }).where(eq(matches.id, matchId));
}

// ---------- clearing a division's format ----------

/** Remove every stage after pool play (and the pool schedule) in a division, if nothing is scored. */
/** Remove a division's Swiss/bracket stages and pool matches. `force` also throws away scores. */
export async function clearDivisionFormat(tx: Tx, tournamentId: number, divisionId: number, force = false) {
  const [div] = await tx.select().from(divisions).where(and(eq(divisions.id, divisionId), eq(divisions.tournamentId, tournamentId)));
  if (!div) throw new ScheduleError("Division not found.");
  const mine = (await stagesOf(tx, tournamentId)).filter((s) => s.divisionId === divisionId);
  const ms = mine.length ? await tx.select().from(matches).where(inArray(matches.stageId, mine.map((s) => s.id))) : [];
  if (!force && ms.some((m) => m.status !== "scheduled" || m.sets.length)) throw new ScheduleError("Some matches have scores; clear them first.");
  const others = mine.filter((s) => s.type !== "pool");
  if (others.length) await tx.delete(stages).where(inArray(stages.id, others.map((s) => s.id)));
  for (const p of mine.filter((s) => s.type === "pool")) {
    await tx.delete(matches).where(eq(matches.stageId, p.id));
  }
  await recomputeEstimates(tx, tournamentId);
}

export async function courtsOf(tx: Tx, tournamentId: number) {
  return tx.select().from(courts).where(eq(courts.tournamentId, tournamentId)).orderBy(asc(courts.sortOrder), asc(courts.id));
}


/**
 * What each open side of a match is waiting on, for matches whose team isn't known yet:
 * "Winner of M39", "Loser of M12", "3rd Swiss", "1st Pool X". Keyed by match id; a side with a
 * team (or nothing to say) is left out.
 */
export async function sideLabels(tx: Tx, tournamentId: number): Promise<Map<number, { a?: string; b?: string; work?: string }>> {
  const r = await buildResolver(tx, tournamentId);
  const out = new Map<number, { a?: string; b?: string; work?: string }>();
  if (!r.matches.length) return out;
  const stageIds = r.stages.map((s) => s.id);
  const seedRows = await tx.select().from(bracketSeeds).where(inArray(bracketSeeds.stageId, stageIds));
  const numberOf = new Map(r.matches.map((m) => [m.id, m.number]));
  const poolRows = await tx.select({ id: pools.id, name: pools.name }).from(pools).where(inArray(pools.stageId, stageIds));
  const poolName = new Map(poolRows.map((p) => [p.id, p.name]));
  const stageById = new Map(r.stages.map((s) => [s.id, s]));
  // Results always read as match numbers ("Winner of M38"), never tags like "PI4".
  const result = (slot: BracketSlot) => (slot.kind === "result" ? `${slot.result === "winner" ? "Winner" : "Loser"} of M${numberOf.get(slot.matchId) ?? "?"}` : null);
  const of = (m: (typeof r.matches)[number], src: SlotSource | null): string | undefined => {
    if (!src) return undefined;
    switch (src.kind) {
      case "seed": {
        const row = seedRows.find((x) => x.stageId === m.stageId && x.seed === src.seed);
        return (row?.slot && result(row.slot)) || row?.label || `Seed ${src.seed}`;
      }
      case "winner":
      case "loser":
        return `${src.kind === "winner" ? "Winner" : "Loser"} of M${numberOf.get(src.matchId) ?? "?"}`;
      case "poolPlace":
        return `${ordinal(src.place)} ${poolName.get(src.poolId) ?? "pool"}`;
      case "slot": {
        if (result(src.slot)) return result(src.slot)!;
        const st = stageById.get(m.stageId);
        const def = st && st.type !== "pool" ? ((st.config as BracketStageConfig | SwissStageConfig).sourceStageId ?? undefined) : undefined;
        return r.label(src.slot, { divisionId: st?.divisionId, defaultStageId: def });
      }
      default:
        return undefined;
    }
  };
  for (const m of r.matches) {
    const x: { a?: string; b?: string; work?: string } = {};
    if (!m.teamAId) x.a = of(m, m.teamASource);
    if (!m.teamBId) x.b = of(m, m.teamBSource);
    if (!m.workTeamId) x.work = of(m, m.workSource);
    if (x.a || x.b || x.work) out.set(m.id, x);
  }
  return out;
}

/** A Swiss match that isn't drawn yet, shown at its held number, time and court. */
export interface SwissPlaceholder {
  number: number;
  stageId: number;
  divisionId: number;
  round: number;
  /** Wave tag like "2B". */
  tag: string | null;
  /** "Swiss 1-1 TBD". */
  label: string;
  courtId: number | null;
  start: Date | null;
}

/** Placeholders for every Swiss round not drawn yet (from the numbers held at build). */
export async function swissPlaceholders(tx: Tx, tournamentId: number): Promise<SwissPlaceholder[]> {
  const [t] = await tx.select().from(tournaments).where(eq(tournaments.id, tournamentId));
  if (!t) return [];
  const all = (await stagesOf(tx, tournamentId)).filter((s) => s.type === "swiss");
  const out: SwissPlaceholder[] = [];
  for (const st of all) {
    const cfg = st.config as SwissStageConfig;
    if (!cfg.reservedNumbers) continue;
    const [div] = await tx.select().from(divisions).where(eq(divisions.id, st.divisionId));
    const block = (div?.formatBuilt as FormatPlan | null)?.blocks.find((b): b is PlanSwiss => b.id === cfg.planBlock && b.kind === "swiss");
    const drawn = new Set((await tx.select({ round: matches.round }).from(matches).where(eq(matches.stageId, st.id))).map((m) => m.round));
    for (const [key, nums] of Object.entries(cfg.reservedNumbers)) {
      const [round, wave] = key.split(":").map(Number) as [number, number];
      if (drawn.has(round)) continue;
      const w = cfg.roundConfigs?.[round - 1]?.waves?.[wave];
      const records = block ? (waveMatchRecords(block, round)[wave] ?? []) : [];
      const start = w?.schedule?.start ? zonedToUtc(w.schedule.start.includes("T") ? w.schedule.start : `${t.startDate}T${w.schedule.start}`, t.timezone) : null;
      const cs = w?.schedule?.courtIds ?? [];
      nums.forEach((n, i) =>
        out.push({
          number: n,
          stageId: st.id,
          divisionId: st.divisionId,
          round,
          tag: w?.label ?? null,
          label: `${st.name} ${records[i] ?? "round " + round} TBD`,
          courtId: cs.length ? cs[i % cs.length]! : null,
          start,
        }),
      );
    }
  }
  return out.sort((a, b) => a.number - b.number);
}

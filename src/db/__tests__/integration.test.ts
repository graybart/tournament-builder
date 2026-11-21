/**
 * Database integration tests: run the real scheduling, scoring and bracket code against Postgres.
 *
 * Skipped unless TEST_DATABASE_URL points at a database that can be wiped (never production):
 *   TEST_DATABASE_URL=postgresql://postgres@localhost:5432/tourney_test pnpm test
 * Migrations are applied automatically. Each test runs in a transaction that is rolled back.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, asc, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "../schema";
import type { Tx } from "../client";
import { createDivision } from "../divisions";
import { generatePoolSchedule } from "../schedule";
import { saveScore } from "../scores";
import { createBracketStage } from "../brackets";
import { findConflicts } from "@/engine/queue";
import { nextPowerOfTwo, seedLineOrder } from "@/engine/bracket";
import { orderBySeed, poolSizes, snakeDistribute } from "@/engine/pools";
import { DEFAULT_BEST_OF_3, DEFAULT_SETTINGS, type BracketSlot } from "@/engine/types";

const url = process.env.TEST_DATABASE_URL;
const { courts, matches, poolTeams, teams, tournaments, bracketSeeds, stages } = schema;

class Rollback extends Error {}

describe.skipIf(!url)("database integration", () => {
  let sql: ReturnType<typeof postgres>;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    sql = postgres(url!, { max: 1, prepare: false, onnotice: () => {} });
    db = drizzle(sql, { schema, casing: "snake_case" });
    await migrate(db, { migrationsFolder: "drizzle" });
  });
  afterAll(async () => {
    await sql?.end();
  });

  /** Run `fn` in a transaction and always roll it back. */
  async function inTx(fn: (tx: Tx) => Promise<void>) {
    await db
      .transaction(async (tx) => {
        await fn(tx as unknown as Tx);
        throw new Rollback();
      })
      .catch((e) => {
        if (!(e instanceof Rollback)) throw e;
      });
  }

  /** A tournament with `courtCount` courts and the given divisions, teams snaked into pools. */
  async function setup(tx: Tx, divs: { name: string; code: string; teams: number; pools: number }[], courtCount: number) {
    const [t] = await tx
      .insert(tournaments)
      .values({
        slug: `it-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: "Integration",
        startDate: "2030-06-01",
        endDate: "2030-06-01",
        settings: { ...DEFAULT_SETTINGS, multiDivision: divs.length > 1 },
      })
      .returning();
    const courtRows = await tx
      .insert(courts)
      .values(Array.from({ length: courtCount }, (_, i) => ({ tournamentId: t!.id, name: `Court ${i + 1}`, sortOrder: i })))
      .returning();
    const out = [];
    for (const d of divs) {
      const created = await createDivision(tx, t!.id, { name: d.name, code: d.code, poolCount: d.pools });
      const teamRows = await tx
        .insert(teams)
        .values(Array.from({ length: d.teams }, (_, i) => ({ tournamentId: t!.id, divisionId: created.division.id, name: `${d.code} Team ${i + 1}`, seed: i + 1 })))
        .returning();
      const sizes = poolSizes(teamRows.length, d.pools);
      const links = snakeDistribute(orderBySeed(teamRows), sizes).flatMap((members, p) =>
        members.map((team, position) => ({ poolId: created.pools[p]!.id, teamId: team.id, position })),
      );
      await tx.insert(poolTeams).values(links);
      out.push({ ...created, teams: teamRows });
    }
    await tx.update(stages).set({ startsAt: new Date("2030-06-01T12:00:00Z") }).where(inArray(stages.id, out.map((o) => o.stage.id)));
    return { t: t!, courts: courtRows, divs: out };
  }

  /** Finish every match of a stage; the lower seed (stronger team) wins 25-20, 25-20. */
  async function playAll(tx: Tx, tid: number, stageId: number) {
    const ms = await tx.select().from(matches).where(eq(matches.stageId, stageId)).orderBy(asc(matches.number));
    const seed = new Map((await tx.select().from(teams).where(eq(teams.tournamentId, tid))).map((x) => [x.id, x.seed ?? 99]));
    for (const m of ms) {
      if (!m.teamAId || !m.teamBId) continue;
      const aWins = seed.get(m.teamAId)! < seed.get(m.teamBId)!;
      const s = aWins ? { a: 25, b: 20 } : { a: 20, b: 25 };
      await saveScore(tx, tid, { matchId: m.id, sets: [s, s], status: "final", expectedVersion: m.version, actor: "test", now: new Date("2030-06-01T13:00:00Z") });
    }
  }

  it("keeps two divisions on their own courts with no double-bookings", async () => {
    await inTx(async (tx) => {
      const { t, courts: cs, divs } = await setup(
        tx,
        [
          { name: "Men", code: "M", teams: 16, pools: 4 },
          { name: "Women", code: "W", teams: 12, pools: 3 },
        ],
        7,
      );
      const menCourts = cs.slice(0, 4).map((c) => c.id);
      const womenCourts = cs.slice(4).map((c) => c.id);
      const nM = await generatePoolSchedule(tx, t.id, divs[0]!.division.id, menCourts);
      const nW = await generatePoolSchedule(tx, t.id, divs[1]!.division.id, womenCourts);
      expect(nM).toBe(24);
      expect(nW).toBe(18);
      const ms = await tx.select().from(matches).where(inArray(matches.stageId, [divs[0]!.stage.id, divs[1]!.stage.id]));
      for (const m of ms) {
        const allowed = m.stageId === divs[0]!.stage.id ? menCourts : womenCourts;
        expect(allowed).toContain(m.courtId);
      }
      const conflicts = findConflicts(
        ms.map((m) => ({
          id: m.id,
          number: m.number,
          courtId: m.courtId,
          queueOrder: m.queueOrder,
          teamAId: m.teamAId,
          teamBId: m.teamBId,
          workTeamId: m.workTeamId,
          start: m.estStart,
          end: m.estStart ? new Date(m.estStart.getTime() + 50 * 60_000) : null,
        })),
        (id) => String(id),
      );
      expect(conflicts.filter((c) => c.kind === "double_booked")).toEqual([]);
    });
  });

  it("a second division sharing courts is queued after the first", async () => {
    await inTx(async (tx) => {
      const { t, courts: cs, divs } = await setup(
        tx,
        [
          { name: "Men", code: "M", teams: 8, pools: 2 },
          { name: "Women", code: "W", teams: 8, pools: 2 },
        ],
        2,
      );
      const ids = cs.map((c) => c.id);
      await generatePoolSchedule(tx, t.id, divs[0]!.division.id, ids);
      await generatePoolSchedule(tx, t.id, divs[1]!.division.id, ids);
      for (const c of ids) {
        const q = await tx.select().from(matches).where(eq(matches.courtId, c)).orderBy(asc(matches.queueOrder));
        const firstWomen = q.findIndex((m) => m.stageId === divs[1]!.stage.id);
        const lastMen = q.map((m) => m.stageId).lastIndexOf(divs[0]!.stage.id);
        expect(firstWomen).toBeGreaterThan(lastMen);
      }
    });
  });

  it("fixed brackets: slots avoid same-pool first-round matches and fill from final standings", async () => {
    await inTx(async (tx) => {
      const { t, courts: cs, divs } = await setup(tx, [{ name: "Open", code: "", teams: 12, pools: 3 }], 3);
      const d = divs[0]!;
      await generatePoolSchedule(tx, t.id, d.division.id, cs.map((c) => c.id));
      const { stage } = await createBracketStage(tx, t.id, {
        name: "Gold",
        sourceStageId: d.stage.id,
        entry: { from: 1, to: 2 },
        thirdPlace: false,
        format: DEFAULT_BEST_OF_3,
      });
      const seeds = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, stage.id)).orderBy(asc(bracketSeeds.seed));
      expect(seeds).toHaveLength(6);
      expect(seeds.every((s) => s.slot && s.label)).toBe(true);
      // No round-1 pairing of two teams from the same pool.
      const order = seedLineOrder(nextPowerOfTwo(6));
      for (let i = 0; i < order.length; i += 2) {
        const a = seeds[order[i]! - 1]?.slot as BracketSlot | undefined;
        const b = seeds[order[i + 1]! - 1]?.slot as BracketSlot | undefined;
        if (a?.kind === "place" && b?.kind === "place") expect(a.poolId).not.toBe(b.poolId);
      }
      // After pool play, each line holds the team that finished in its slot.
      await playAll(tx, t.id, d.stage.id);
      const after = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, stage.id)).orderBy(asc(bracketSeeds.seed));
      const links = await tx.select().from(poolTeams).where(inArray(poolTeams.poolId, d.pools.map((p) => p.id)));
      const seedOf = new Map(d.teams.map((x) => [x.id, x.seed!]));
      for (const s of after) {
        const slot = s.slot as Extract<BracketSlot, { kind: "place" }>;
        // Strongest seed wins every match, so 1st in a pool = its best seed, 2nd = next best.
        const members = links.filter((l) => l.poolId === slot.poolId).map((l) => l.teamId).sort((a, b) => seedOf.get(a)! - seedOf.get(b)!);
        expect(s.teamId).toBe(members[slot.place - 1]);
      }
      // Bracket matches only use this tournament's courts, and round 1 now has both teams.
      const r1 = await tx.select().from(matches).where(and(eq(matches.stageId, stage.id), eq(matches.round, 1)));
      expect(r1.every((m) => m.teamAId && m.teamBId)).toBe(true);
    });
  });

  it("a corrected pool result moves teams in a bracket that hasn't started", async () => {
    await inTx(async (tx) => {
      const { t, courts: cs, divs } = await setup(tx, [{ name: "Open", code: "", teams: 8, pools: 2 }], 2);
      const d = divs[0]!;
      await generatePoolSchedule(tx, t.id, d.division.id, cs.map((c) => c.id));
      const { stage } = await createBracketStage(tx, t.id, { name: "Gold", sourceStageId: d.stage.id, entry: { from: 1, to: 2 }, thirdPlace: false, format: DEFAULT_BEST_OF_3 });
      await playAll(tx, t.id, d.stage.id);
      const before = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, stage.id)).orderBy(asc(bracketSeeds.seed));
      // Flip every match the 1st-place team of pool A played, so it drops.
      const firstA = before.find((s) => (s.slot as Extract<BracketSlot, { kind: "place" }>).place === 1 && (s.slot as { poolId: number }).poolId === d.pools[0]!.id)!;
      const ms = await tx.select().from(matches).where(eq(matches.stageId, d.stage.id));
      for (const m of ms.filter((x) => x.teamAId === firstA.teamId || x.teamBId === firstA.teamId)) {
        const loseA = m.teamAId === firstA.teamId;
        const s = loseA ? { a: 10, b: 25 } : { a: 25, b: 10 };
        await saveScore(tx, t.id, { matchId: m.id, sets: [s, s], status: "final", expectedVersion: m.version, actor: "test", reason: "correction", now: new Date("2030-06-01T14:00:00Z") });
      }
      const after = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, stage.id)).orderBy(asc(bracketSeeds.seed));
      const line = after.find((s) => s.seed === firstA.seed)!;
      expect(line.teamId).not.toBe(firstA.teamId);
    });
  });
});

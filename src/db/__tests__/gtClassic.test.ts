/**
 * GT Classic end to end: build the format, play the whole day with random results, and check the
 * spec's rules (waves, refs, draws, tiers, play-in, Gold swap, Bronze permutation).
 * Needs TEST_DATABASE_URL (see integration.test.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, asc, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "../schema";
import type { Tx } from "../client";
import { createDivision } from "../divisions";
import { createGtClassic } from "../presets";
import { proposeDraw, publishDraw, setDrawPairs, sideLabels, swissFinalOrder, swissPlaceholders } from "../format";
import { playMatch } from "../simulate";
import { rng } from "@/engine/swissDraw";
import { DEFAULT_SETTINGS } from "@/engine/types";

const url = process.env.TEST_DATABASE_URL;
const { courts, matches, teams, tournaments, stages, bracketSeeds, pools, poolTeams } = schema;
class Rollback extends Error {}

describe.skipIf(!url)("GT Classic format", () => {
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

  async function setup(tx: Tx) {
    const [t] = await tx
      .insert(tournaments)
      .values({ slug: `gt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: "GT", startDate: "2030-06-01", endDate: "2030-06-01", settings: DEFAULT_SETTINGS })
      .returning();
    const cs = await tx
      .insert(courts)
      .values(Array.from({ length: 6 }, (_, i) => ({ tournamentId: t!.id, name: `Ct ${i + 1}`, sortOrder: i })))
      .returning();
    const { division } = await createDivision(tx, t!.id, { name: "Open", code: "", poolCount: 2 });
    const ts = await tx
      .insert(teams)
      .values(Array.from({ length: 24 }, (_, i) => ({ tournamentId: t!.id, divisionId: division.id, name: `T${i + 1}`, seed: i + 1 })))
      .returning();
    return { t: t!, courts: cs, division, teamOfSeed: (s: number) => ts[s - 1]!.id, seedOf: new Map(ts.map((x) => [x.id, x.seed!])) };
  }

  const stageMatches = async (tx: Tx, name: string, divisionId: number) => {
    const [s] = await tx.select().from(stages).where(and(eq(stages.divisionId, divisionId), eq(stages.name, name)));
    return { stage: s!, ms: await tx.select().from(matches).where(eq(matches.stageId, s!.id)).orderBy(asc(matches.round), asc(matches.bracketPos)) };
  };

  it("runs a whole day by the spec", async () => {
    await inTx(async (tx) => {
      const { t, courts: cs, division, teamOfSeed, seedOf } = await setup(tx);
      const rand = rng(7);
      await createGtClassic(tx, t.id, { divisionId: division.id });

      // ---- Round 1: fold, waves, courts, refs ----
      const sw = await stageMatches(tx, "Swiss", division.id);
      expect(sw.ms).toHaveLength(8);
      const r1a = sw.ms.filter((m) => m.label === "1A");
      const r1b = sw.ms.filter((m) => m.label === "1B");
      expect(r1a.map((m) => [seedOf.get(m.teamAId!), seedOf.get(m.teamBId!)])).toEqual([[1, 9], [3, 11], [5, 13], [7, 15]]);
      expect(r1b.map((m) => [seedOf.get(m.teamAId!), seedOf.get(m.teamBId!)])).toEqual([[2, 10], [4, 12], [6, 14], [8, 16]]);
      expect(r1a.map((m) => m.workTeamId && seedOf.get(m.workTeamId))).toEqual([8, 6, 4, 2]);
      expect(r1a.map((m) => cs.findIndex((c) => c.id === m.courtId) + 1)).toEqual([4, 2, 1, 3]);
      expect(r1b.every((m) => m.workTeamId === null)).toBe(true);
      const all = await tx.select().from(matches).where(inArray(matches.stageId, (await tx.select().from(stages).where(eq(stages.divisionId, division.id))).map((s) => s.id)));
      expect(all).toHaveLength(8 + 12 + 4 + 21);

      for (const m of r1a) await playMatch(tx, t.id, m.id, rand);
      // 1B refs are the 1A losers on the same court slot.
      const r1bAfter = (await stageMatches(tx, "Swiss", division.id)).ms.filter((m) => m.label === "1B");
      const r1aDone = (await stageMatches(tx, "Swiss", division.id)).ms.filter((m) => m.label === "1A");
      r1bAfter.forEach((m, i) => {
        const a = r1aDone[i]!;
        const loser = a.sets.filter((s) => s.a > s.b).length >= 2 ? a.teamBId : a.teamAId;
        expect(m.workTeamId).toBe(loser);
      });
      for (const m of r1bAfter) await playMatch(tx, t.id, m.id, rand);

      // No projected matchups: brackets fed by the unfinished Swiss/pools have no teams yet,
      // and say what they wait on instead; undrawn Swiss rounds show as "Swiss 1-0 TBD".
      const later = await tx.select().from(matches).where(inArray(matches.stageId, (await tx.select().from(stages).where(and(eq(stages.divisionId, division.id), inArray(stages.type, ["bracket"])))).map((s) => s.id)));
      expect(later.some((m) => m.teamAId || m.teamBId)).toBe(false);
      expect(later.some((m) => m.workTeamId)).toBe(false);
      const open = await sideLabels(tx, t.id);
      const gold1 = (await stageMatches(tx, "Gold", division.id)).ms[0]!;
      expect(open.get(gold1.id)?.a).toMatch(/Swiss/);
      const silverSf = (await stageMatches(tx, "Silver", division.id)).ms.find((m) => m.round === 2)!;
      expect(open.get(silverSf.id)?.a).toMatch(/^Winner of M\d+$/);
      const ph = await swissPlaceholders(tx, t.id);
      expect(ph.map((p) => p.label)).toContain("Swiss 1-1 TBD");
      expect(ph.filter((p) => p.round === 2).map((p) => p.label)).toEqual([...Array(4).fill("Swiss 0-1 TBD"), ...Array(4).fill("Swiss 1-0 TBD")]);

      // ---- Draw 1: 0-1 group plays first (2A), then 1-0 (2B); typed-in override works ----
      const d1 = await proposeDraw(tx, t.id, sw.stage.id, { seed: 1 });
      expect(d1.groups.map((g) => `${g.wins}-${g.losses}:${g.teamIds.length}`)).toEqual(["0-1:8", "1-0:8"]);
      const typed = [...d1.groups[0]!.teamIds];
      await setDrawPairs(tx, t.id, sw.stage.id, 0, [[typed[0]!, typed[1]!], [typed[2]!, typed[3]!], [typed[4]!, typed[5]!], [typed[6]!, typed[7]!]]);
      await expect(setDrawPairs(tx, t.id, sw.stage.id, 0, [[typed[0]!, typed[0]!]])).rejects.toThrow();
      await publishDraw(tx, t.id, sw.stage.id);
      let r = await stageMatches(tx, "Swiss", division.id);
      const r2a = r.ms.filter((m) => m.label === "2A");
      expect(r2a.map((m) => m.teamAId)).toEqual([typed[0], typed[2], typed[4], typed[6]]);
      // 2A refs are the 1A winners.
      const winners1a = new Set(r1aDone.map((a) => (a.sets.filter((s) => s.a > s.b).length >= 2 ? a.teamAId : a.teamBId)));
      for (const m of r2a) expect(winners1a.has(m.workTeamId!)).toBe(true);
      for (const m of r.ms.filter((m) => m.round === 2)) await playMatch(tx, t.id, m.id, rand);

      // ---- Draw 2: 1-1 (3A) then 2-0 (3B); 0-2 sits out; no rematches ----
      const d2 = await proposeDraw(tx, t.id, sw.stage.id, { seed: 2 });
      expect(d2.groups.map((g) => `${g.wins}-${g.losses}:${g.teamIds.length}`)).toEqual(["1-1:8", "2-0:4"]);
      expect(d2.groups.every((g) => g.rematches === 0)).toBe(true);
      await publishDraw(tx, t.id, sw.stage.id);
      r = await stageMatches(tx, "Swiss", division.id);
      const r3 = r.ms.filter((m) => m.round === 3);
      expect(r3.map((m) => m.label)).toEqual(["3A", "3A", "3A", "3A", "3B", "3B"]);
      expect(r3.every((m) => m.matchFormat?.sets === 1)).toBe(true);
      expect(r3.filter((m) => m.label === "3B").map((m) => cs.findIndex((c) => c.id === m.courtId) + 1)).toEqual([2, 4]);
      // Numbers run in time order, with the drawn Swiss rounds filling the numbers held for them.
      const numbered = await tx.select().from(matches).where(inArray(matches.stageId, (await tx.select().from(stages).where(eq(stages.divisionId, division.id))).map((s) => s.id)));
      expect(numbered.map((m) => m.number).sort((x, y) => x - y)).toEqual(numbered.map((_, i) => i + 1));
      const pinned = numbered.filter((m) => m.notBefore).sort((x, y) => x.number - y.number);
      for (let i = 1; i < pinned.length; i++) expect(pinned[i]!.notBefore!.getTime()).toBeGreaterThanOrEqual(pinned[i - 1]!.notBefore!.getTime());
      const met = new Set(r.ms.filter((m) => m.round < 3).map((m) => [m.teamAId, m.teamBId].sort().join("-")));
      for (const m of r3) expect(met.has([m.teamAId, m.teamBId].sort().join("-"))).toBe(false);
      // The play-in (13th–16th = the 0-2 teams) is set after round 2, so it runs alongside 3B,
      // not after it.
      const piNow = await stageMatches(tx, "Silver Play-In", division.id);
      const b3 = r3.filter((m) => m.label === "3B");
      for (const m of piNow.ms) {
        expect(m.estStart?.getTime()).toBe(m.notBefore?.getTime());
        expect(m.estStart!.getTime()).toBeLessThan(Math.max(...b3.map((x) => x.estStart!.getTime())) + 60_000 * 10);
      }

      // ---- Pools: snake, custom order, refs, 45-minute pins ----
      const pl = await stageMatches(tx, "Pool Play", division.id);
      const poolRows = await tx.select().from(pools).where(eq(pools.stageId, pl.stage.id)).orderBy(asc(pools.sortOrder));
      const members = await tx.select().from(poolTeams).where(inArray(poolTeams.poolId, poolRows.map((p) => p.id))).orderBy(asc(poolTeams.position));
      expect(members.filter((m) => m.poolId === poolRows[0]!.id).map((m) => seedOf.get(m.teamId))).toEqual([17, 20, 21, 24]);
      const xMatches = pl.ms.filter((m) => m.poolId === poolRows[0]!.id).sort((a, b) => a.round - b.round);
      expect(xMatches.map((m) => [seedOf.get(m.teamAId!), seedOf.get(m.teamBId!), seedOf.get(m.workTeamId!)])).toEqual([
        [17, 21, 20],
        [20, 24, 17],
        [17, 24, 21],
        [20, 21, 24],
        [17, 20, 21],
        [21, 24, 17],
      ]);
      expect((xMatches[1]!.notBefore!.getTime() - xMatches[0]!.notBefore!.getTime()) / 60000).toBe(45);
      for (const m of pl.ms) await playMatch(tx, t.id, m.id, rand);
      // 3B refs: X4 and Y4.
      r = await stageMatches(tx, "Swiss", division.id);
      expect(r.ms.filter((m) => m.label === "3B").every((m) => m.workTeamId !== null)).toBe(true);
      for (const m of r.ms.filter((m) => m.round === 3)) await playMatch(tx, t.id, m.id, rand);
      r = await stageMatches(tx, "Swiss", division.id);

      // ---- Tiers: 2×3-0, 2×2-1(3B), 4×2-1(3A), 4×1-2, 4×0-2 ----
      const order = await swissFinalOrder(tx, t.id, r.stage);
      expect(order.complete).toBe(true);
      expect(order.rows.map((x) => `${x.wins}-${x.losses}`)).toEqual([
        "3-0", "3-0", "2-1", "2-1", "2-1", "2-1", "2-1", "2-1", "1-2", "1-2", "1-2", "1-2", "0-2", "0-2", "0-2", "0-2",
      ]);
      // Seeds 3–4 are the 3B losers.
      const bLosers = r.ms.filter((m) => m.label === "3B").map((m) => (m.sets[0]!.a > m.sets[0]!.b ? m.teamBId : m.teamAId));
      expect(new Set([order.rows[2]!.teamId, order.rows[3]!.teamId])).toEqual(new Set(bLosers));

      // ---- Play-in: 13v20, 14v19, 15v18, 16v17 ----
      const pi = await stageMatches(tx, "Silver Play-In", division.id);
      const piSeeds = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, pi.stage.id)).orderBy(asc(bracketSeeds.seed));
      const swissAt = (place: number) => order.rows[place - 1]!.teamId;
      expect(piSeeds.slice(0, 4).map((s) => s.teamId)).toEqual([swissAt(13), swissAt(14), swissAt(15), swissAt(16)]);
      const byLabel = (l: string) => pi.ms.find((m) => m.label === l)!;
      expect(byLabel("PI1").teamAId).toBe(swissAt(13));
      expect(byLabel("PI1").teamBId).toBe(piSeeds[7]!.teamId);
      expect(byLabel("PI4").teamBId).toBe(piSeeds[4]!.teamId);
      expect(byLabel("PI1").workTeamId).toBe(swissAt(9));
      expect(piSeeds.slice(4).every((s) => s.teamId !== null)).toBe(true);

      // ---- Gold: Swiss 1–8, no first-round Swiss rematch ----
      const gold = await stageMatches(tx, "Gold", division.id);
      const swissMet = new Set(r.ms.map((m) => [m.teamAId, m.teamBId].sort().join("-")));
      const goldQF = gold.ms.filter((m) => m.round === 1);
      expect(goldQF.every((m) => m.teamAId && m.teamBId)).toBe(true);
      const goldRematches = goldQF.filter((m) => swissMet.has([m.teamAId, m.teamBId].sort().join("-"))).length;
      const goldSeeds = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, gold.stage.id)).orderBy(asc(bracketSeeds.seed));
      // Lines 1–4 untouched; only 5 and 6 may swap.
      expect(goldSeeds.slice(0, 4).map((s) => s.teamId)).toEqual([swissAt(1), swissAt(2), swissAt(3), swissAt(4)]);
      expect(new Set(goldSeeds.slice(4, 6).map((s) => s.teamId))).toEqual(new Set([swissAt(5), swissAt(6)]));
      // Swapping 5/6 can't always fix everything, but it must never be worse than the default.
      const pairsDefault = [[1, 8], [4, 5], [3, 6], [2, 7]].filter(([a, b]) => swissMet.has([swissAt(a!), swissAt(b!)].sort().join("-"))).length;
      expect(goldRematches).toBeLessThanOrEqual(pairsDefault);

      for (const m of pi.ms) await playMatch(tx, t.id, m.id, rand);
      // ---- Silver lines 5–8 = play-in winners; Bronze = losers, no pool rematch if avoidable ----
      const silver = await stageMatches(tx, "Silver", division.id);
      expect(silver.ms.filter((m) => m.round === 1).every((m) => m.teamAId && m.teamBId)).toBe(true);
      const bronze = await stageMatches(tx, "Bronze", division.id);
      const poolOf = new Map(members.map((m) => [m.teamId, m.poolId]));
      for (const m of bronze.ms.filter((m) => m.round === 1)) {
        expect(m.teamAId && m.teamBId).toBeTruthy();
        expect(poolOf.has(m.teamAId!) && poolOf.get(m.teamAId!) === poolOf.get(m.teamBId!)).toBe(false);
      }
      expect(bronze.ms.find((m) => m.label === "B1")!.workTeamId).toBe(bronze.ms.find((m) => m.label === "B2")!.teamAId);

      // ---- Play the brackets out ----
      for (let round = 1; round <= 3; round++) {
        for (const name of ["Gold", "Silver", "Bronze"]) {
          const b = await stageMatches(tx, name, division.id);
          for (const m of b.ms.filter((x) => x.round === round)) await playMatch(tx, t.id, m.id, rand);
        }
      }
      for (const name of ["Gold", "Silver", "Bronze"]) {
        const b = await stageMatches(tx, name, division.id);
        expect(b.ms.every((m) => m.status === "final")).toBe(true);
        expect(b.ms.find((m) => m.round === 3)!.workTeamId).not.toBeNull();
      }
      void teamOfSeed;
    });
  }, 60_000);
});

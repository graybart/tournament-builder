/** Score reporting: reports that count right away, reports that wait for approval, match links. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { and, asc, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "../schema";
import type { Tx } from "../client";
import { createDivision } from "../divisions";
import { generatePoolSchedule } from "../schedule";
import { orderBySeed, poolSizes, snakeDistribute } from "@/engine/pools";
import { DEFAULT_SETTINGS } from "@/engine/types";
import { decideReport, ensureReportTokens, matchByToken, pendingReports, regenerateReportTokens, submitReport } from "../reports";
import { listNotifications } from "../notifications";

const url = process.env.TEST_DATABASE_URL;
const { courts, matches, poolTeams, teams, tournaments, stages, scoreAudit } = schema;
class Rollback extends Error {}

describe.skipIf(!url)("score reporting", () => {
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
  async function build(tx: Tx, approval: boolean, links = false) {
    const [t] = await tx
      .insert(tournaments)
      .values({
        slug: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: "Reports",
        startDate: "2030-06-01",
        endDate: "2030-06-01",
        settings: { ...DEFAULT_SETTINGS, reporting: { password: true, approval, links } },
      })
      .returning();
    const cs = await tx.insert(courts).values([{ tournamentId: t!.id, name: "Court 1", sortOrder: 0 }]).returning();
    const created = await createDivision(tx, t!.id, { name: "Open", code: "O", poolCount: 1 });
    const ts = await tx
      .insert(teams)
      .values(Array.from({ length: 4 }, (_, i) => ({ tournamentId: t!.id, divisionId: created.division.id, name: `Team ${i + 1}`, seed: i + 1 })))
      .returning();
    const links2 = snakeDistribute(orderBySeed(ts), poolSizes(4, 1)).flatMap((members, p) => members.map((team, position) => ({ poolId: created.pools[p]!.id, teamId: team.id, position })));
    await tx.insert(poolTeams).values(links2);
    await tx.update(stages).set({ startsAt: new Date("2030-06-01T12:00:00Z") }).where(inArray(stages.id, [created.stage.id]));
    await generatePoolSchedule(tx, t!.id, created.division.id, cs.map((c) => c.id));
    const ms = await tx.select().from(matches).where(eq(matches.stageId, created.stage.id)).orderBy(asc(matches.number));
    return { t: t!, ms };
  }
  const win = [
    { a: 25, b: 20 },
    { a: 25, b: 18 },
  ];

  it("counts a reported score right away when approval is off, with the reporter in the edit log", async () => {
    await inTx(async (tx) => {
      const { t, ms } = await build(tx, false);
      const out = await submitReport(tx, t.id, { matchId: ms[0]!.id, sets: win, reporter: "Sam", via: "password" });
      expect(out.status).toBe("applied");
      const [m] = await tx.select().from(matches).where(eq(matches.id, ms[0]!.id));
      expect(m!.status).toBe("final");
      const [log] = await tx.select().from(scoreAudit).where(eq(scoreAudit.matchId, m!.id));
      expect(log!.actor).toBe("Sam (reporting password)");
      // Reporters can't change a final score.
      await expect(submitReport(tx, t.id, { matchId: m!.id, sets: win, reporter: "Sam", via: "password" })).rejects.toThrow(/already final/);
    });
  });

  it("holds reports for approval, replaces the same person's earlier report, and applies the approved one", async () => {
    await inTx(async (tx) => {
      const { t, ms } = await build(tx, true);
      const id = ms[0]!.id;
      expect((await submitReport(tx, t.id, { matchId: id, sets: [{ a: 25, b: 10 }, { a: 25, b: 11 }], reporter: "Sam", via: "scorer" })).status).toBe("pending");
      await submitReport(tx, t.id, { matchId: id, sets: win, reporter: "Sam", via: "scorer" });
      await submitReport(tx, t.id, { matchId: id, sets: [{ a: 20, b: 25 }, { a: 18, b: 25 }], reporter: "Alex", via: "link" });
      let pending = await pendingReports(tx, t.id);
      expect(pending.map((p) => p.reporter)).toEqual(["Sam", "Alex"]);
      const [m0] = await tx.select().from(matches).where(eq(matches.id, id));
      expect(m0!.status).not.toBe("final");
      expect((await listNotifications(tx, t.id)).filter((a) => a.kind === "report")).toHaveLength(2);

      expect(await decideReport(tx, t.id, pending[0]!.id, true, "Grady")).toMatch(/final/);
      const [m1] = await tx.select().from(matches).where(eq(matches.id, id));
      expect(m1!.sets).toEqual(win);
      // Approving one settles the others for that match.
      pending = await pendingReports(tx, t.id);
      expect(pending).toHaveLength(0);
      // Admins can still enter a score for a final match through the admin path.
      await expect(submitReport(tx, t.id, { matchId: id, sets: win, reporter: "Grady", via: "admin" })).resolves.toMatchObject({ status: "applied" });
    });
  });

  it("rejects bad scores and reports for undecided teams", async () => {
    await inTx(async (tx) => {
      const { t, ms } = await build(tx, false);
      await expect(submitReport(tx, t.id, { matchId: ms[0]!.id, sets: [{ a: 25, b: 25 }], reporter: "Sam", via: "password" })).rejects.toThrow(/tied/);
      await expect(submitReport(tx, t.id, { matchId: ms[0]!.id, sets: [], reporter: "Sam", via: "password" })).rejects.toThrow(/each set/);
    });
  });

  it("gives every match a link that only works while links are on", async () => {
    await inTx(async (tx) => {
      const { t, ms } = await build(tx, false, true);
      expect(await ensureReportTokens(tx, t.id)).toBe(ms.length);
      const [m] = await tx.select().from(matches).where(eq(matches.id, ms[0]!.id));
      expect(await matchByToken(tx, m!.reportToken!)).toMatchObject({ matchId: m!.id, tournamentId: t.id, passwordRequired: false });
      await regenerateReportTokens(tx, t.id);
      expect(await matchByToken(tx, m!.reportToken!)).toBeNull();
      const [m2] = await tx.select().from(matches).where(eq(matches.id, ms[0]!.id));
      await tx.update(tournaments).set({ settings: { ...t.settings, reporting: { mode: "scorers" } } }).where(eq(tournaments.id, t.id));
      expect(await matchByToken(tx, m2!.reportToken!)).toBeNull();
      expect(await matchByToken(tx, "bad token!")).toBeNull();
    });
  });
});

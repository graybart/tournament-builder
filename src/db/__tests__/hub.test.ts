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
import { orderBySeed, poolSizes, snakeDistribute } from "@/engine/pools";
import { DEFAULT_SETTINGS } from "@/engine/types";
import { confirmResult, defaultHubCourt, fillHubCourts, hubView, ingestHub, listAlerts, setCourtMatch, setHubCourt, setMatchSide } from "../hub";
import type { PostedMsg } from "@/lib/hub/protocol";
import { dismissNotification, listNotifications } from "../notifications";

const url = process.env.TEST_DATABASE_URL;
const { courts, matches, poolTeams, teams, tournaments, stages, courtBoards, courtScoreEvents } = schema;

class Rollback extends Error {}

describe.skipIf(!url)("scoreboard hub", () => {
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

  let seq = 0;
  const score = (court: number, home: number, away: number, extra: Partial<PostedMsg> = {}): PostedMsg =>
    ({ t: "score", court, seq: ++seq, att: 0, home, away, set: 1, hs: 0, as: 0, rssi: -60, hops: 0, ...extra }) as PostedMsg;
  /** Rally to a set score one point at a time. */
  function rally(court: number, to: [number, number], from: [number, number] = [0, 0]): PostedMsg[] {
    const out: PostedMsg[] = [];
    let [h, a] = from;
    while (h < to[0] || a < to[1]) {
      if (h < to[0] && (a >= to[1] || (h + a) % 2 === 0)) h++;
      else a++;
      out.push(score(court, h, a));
    }
    return out;
  }

  async function build(tx: Tx) {
    const { t, courts: cs, divs } = await setup(tx, [{ name: "Open", code: "O", teams: 8, pools: 2 }], 2);
    await generatePoolSchedule(tx, t.id, divs[0]!.division.id, cs.map((c) => c.id));
    await setHubCourt(tx, t.id, cs[0]!.id, 3);
    const onCourt = await tx.select().from(matches).where(eq(matches.courtId, cs[0]!.id)).orderBy(asc(matches.queueOrder));
    return { t, court: cs[0]!, onCourt };
  }

  it("scores a match, moves on to the next one after a reset, and waits for confirmation", async () => {
    await inTx(async (tx) => {
      const { t, court, onCourt } = await build(tx);
      const [m1, m2] = onCourt;
      // Set 1, a retried message (same seq), reset, set 2: the 2-set pool match is over.
      const set1 = rally(3, [25, 20]);
      await ingestHub(tx, t.id, [...set1, { ...set1[5]!, att: 1 } as PostedMsg]);
      await ingestHub(tx, t.id, [score(3, 0, 0, { set: 2, hs: 1 }), ...rally(3, [18, 25]).map((m) => ({ ...m, set: 2, hs: 1 }) as PostedMsg)]);
      let [b] = await tx.select().from(courtBoards).where(eq(courtBoards.courtId, court.id));
      expect(b!.matchId).toBe(m1!.id);
      expect(b!.derived!.over).toBe(true);
      expect(b!.derived!.sets).toEqual([{ home: 25, away: 20 }, { home: 18, away: 25 }]);
      expect((await tx.select().from(matches).where(eq(matches.id, m1!.id)))[0]!.status).toBe("live");
      expect((await tx.select().from(courtScoreEvents).where(eq(courtScoreEvents.matchId, m1!.id))).length).toBe(25 + 20 + 1 + 18 + 25);
      expect((await listAlerts(tx, t.id)).map((a) => a.kind)).toEqual(["confirm"]);

      // Console reset and the next match starts without anyone confirming M1.
      await ingestHub(tx, t.id, [score(3, 0, 0), score(3, 1, 0), score(3, 1, 1)]);
      [b] = await tx.select().from(courtBoards).where(eq(courtBoards.courtId, court.id));
      expect(b!.matchId).toBe(m2!.id);
      expect(b!.state).toMatchObject({ left: 1, right: 1, set: 1 });
      expect((await listAlerts(tx, t.id)).map((a) => a.kind)).toEqual(["unconfirmed"]);

      // The director confirms M1 (with sides as HOME = team A).
      const v = (await tx.select().from(matches).where(eq(matches.id, m1!.id)))[0]!.version;
      await confirmResult(tx, t.id, { matchId: m1!.id, sets: [{ a: 25, b: 20 }, { a: 18, b: 25 }], expectedVersion: v, actor: "TD" });
      expect((await tx.select().from(matches).where(eq(matches.id, m1!.id)))[0]!.status).toBe("final");
      expect(await listAlerts(tx, t.id)).toEqual([]);
      const view = await hubView(tx, t.id);
      expect(view[0]!.board!.matchId).toBe(m2!.id);
    });
  });

  it("flags scorer mistakes and clears them when fixed", async () => {
    await inTx(async (tx) => {
      const { t } = await build(tx);
      await ingestHub(tx, t.id, rally(3, [25, 22]));
      // Reset without SET +1, then a few points.
      await ingestHub(tx, t.id, [score(3, 0, 0), ...rally(3, [2, 2])]);
      expect((await listAlerts(tx, t.id)).map((a) => a.kind).sort()).toEqual(["set_number", "sets_won"]);
      // The scorer fixes the console.
      await ingestHub(tx, t.id, [score(3, 3, 2, { set: 2, hs: 1, as: 0 })]);
      expect(await listAlerts(tx, t.id)).toEqual([]);
    });
  });

  it("treats a reboot as a new seq range, fills gaps from heartbeats, and flags unmapped courts", async () => {
    await inTx(async (tx) => {
      const { t, court } = await build(tx);
      await ingestHub(tx, t.id, [score(3, 1, 0, { seq: 1 }), score(3, 2, 0, { seq: 2 })]);
      await ingestHub(tx, t.id, [{ t: "reboot", court: 3, rid: "r1" }, score(3, 3, 0, { seq: 1 }), { t: "reboot", court: 3, rid: "r1" }]);
      await ingestHub(tx, t.id, [{ t: "hb", court: 3, seq: 9, home: 4, away: 0, set: 1, hs: 0, as: 0, rssi: -70, hops: 1, hubRssi: -60, up: 1 }]);
      const ev = await tx.select().from(courtScoreEvents).where(eq(courtScoreEvents.courtId, court.id)).orderBy(asc(courtScoreEvents.id));
      expect(ev.map((e) => [e.key, e.home])).toEqual([
        ["0:s:1", 1],
        ["0:s:2", 2],
        ["1:s:1", 3],
        ["1:h:9", 4],
      ]);
      const [b] = await tx.select().from(courtBoards).where(eq(courtBoards.courtId, court.id));
      expect(b!.hops).toBe(1);
      // A restart whose reboot message was lost: seq jumps back, and the score still counts.
      await ingestHub(tx, t.id, [score(3, 5, 0, { seq: 50 }), score(3, 6, 0, { seq: 1 })]);
      const keys = (await tx.select().from(courtScoreEvents).where(eq(courtScoreEvents.courtId, court.id))).map((e) => e.key);
      expect(keys.slice(-2)).toEqual(["1:s:50", "2:s:1"]);
      await ingestHub(tx, t.id, [score(5, 1, 0)]);
      expect((await listAlerts(tx, t.id)).map((a) => a.kind)).toEqual(["unmapped"]);
    });
  });

  it("lets the director move the scores to another match and swap sides", async () => {
    await inTx(async (tx) => {
      const { t, court, onCourt } = await build(tx);
      const [m1, m2] = onCourt;
      await ingestHub(tx, t.id, rally(3, [5, 3]));
      expect((await tx.select().from(matches).where(eq(matches.id, m1!.id)))[0]!.status).toBe("live");
      await setCourtMatch(tx, t.id, court.id, m2!.id, true);
      expect((await tx.select().from(matches).where(eq(matches.id, m1!.id)))[0]!.status).toBe("scheduled");
      expect((await tx.select().from(matches).where(eq(matches.id, m2!.id)))[0]!.status).toBe("live");
      expect((await tx.select().from(courtScoreEvents).where(eq(courtScoreEvents.matchId, m2!.id))).length).toBe(8);
      // Teams changed ends for set 2: HOME is team B from then on; set 1 keeps HOME = A.
      await setMatchSide(tx, t.id, m2!.id, 1, false);
      const [after] = await tx.select().from(matches).where(eq(matches.id, m2!.id));
      expect(after!.homeSides).toEqual([true, false]);
      const [b] = await tx.select().from(courtBoards).where(eq(courtBoards.courtId, court.id));
      expect(b!.matchPinned).toBe(true);
    });
  });

  it("defaults each court's hub number to its own number, and keeps a cleared one cleared", async () => {
    expect(defaultHubCourt("Court 4", 0)).toBe(4);
    expect(defaultHubCourt("Center", 2)).toBe(3);
    await inTx(async (tx) => {
      const { t, courts: cs } = await setup(tx, [{ name: "Open", code: "O", teams: 4, pools: 1 }], 3);
      await tx.update(courts).set({ hubCourt: null }).where(eq(courts.tournamentId, t.id));
      await setHubCourt(tx, t.id, cs[1]!.id, null);
      await fillHubCourts(tx, t.id);
      const rows = await tx.select().from(courts).where(eq(courts.tournamentId, t.id)).orderBy(asc(courts.sortOrder));
      expect(rows.map((r) => r.hubCourt)).toEqual([1, 0, 3]);
    });
  });

  it("notifies about overdue matches and idle courts, and remembers dismissals", async () => {
    await inTx(async (tx) => {
      const { t, onCourt } = await build(tx);
      const [m1, m2] = onCourt;
      const now = new Date();
      await tx.update(matches).set({ status: "live", actualStart: new Date(now.getTime() - 75 * 60_000) }).where(eq(matches.id, m1!.id));
      let n = await listNotifications(tx, t.id, now);
      expect(n.map((x) => x.kind)).toEqual(["overdue"]);
      expect(n[0]!.message).toContain(`M${m1!.number}`);
      // It finished 15 minutes ago and the next match still hasn't started.
      await tx.update(matches).set({ status: "final", sets: [{ a: 25, b: 20 }, { a: 25, b: 21 }], finalizedAt: new Date(now.getTime() - 15 * 60_000) }).where(eq(matches.id, m1!.id));
      n = await listNotifications(tx, t.id, now);
      expect(n.map((x) => x.kind)).toEqual(["idle"]);
      expect(n[0]!.message).toContain(`M${m2!.number}`);
      await dismissNotification(tx, t.id, n[0]!.key);
      expect(await listNotifications(tx, t.id, now)).toEqual([]);
    });
  });

  it("leaves the match alone when auto-live is off", async () => {
    await inTx(async (tx) => {
      const { t, onCourt } = await build(tx);
      await tx.update(tournaments).set({ settings: { ...DEFAULT_SETTINGS, autoLive: false } }).where(eq(tournaments.id, t.id));
      await ingestHub(tx, t.id, rally(3, [3, 1]));
      expect((await tx.select().from(matches).where(eq(matches.id, onCourt[0]!.id)))[0]!.status).toBe("scheduled");
    });
  });
});

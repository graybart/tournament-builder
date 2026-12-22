/** Who has the USB hub: one page at a time, others see it, admins can disconnect it. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "../schema";
import type { Tx } from "../client";
import { DEFAULT_SETTINGS } from "@/engine/types";
import { HUB_SESSION_STALE_MS, claimHub, hubSession, kickHub, releaseHub } from "../hubSession";

const url = process.env.TEST_DATABASE_URL;
class Rollback extends Error {}

describe.skipIf(!url)("hub session", () => {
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
  const sky = { accountId: null, name: "Sky", username: "scorer1" };
  const grady = { accountId: null, name: "Grady", username: "grady" };

  it("lets one page hold the hub, shows it to others, and hands it over on kick, release or silence", async () => {
    await inTx(async (tx) => {
      const [t] = await tx
        .insert(schema.tournaments)
        .values({ slug: `hs-${Date.now()}`, name: "Hub", startDate: "2030-06-01", endDate: "2030-06-01", settings: DEFAULT_SETTINGS })
        .returning();
      const tid = t!.id;
      const t0 = new Date("2030-06-01T12:00:00Z");
      expect(await hubSession(tx, tid, "aaaaaaaa", t0)).toBeNull();
      expect(await claimHub(tx, tid, "aaaaaaaa", sky, { fw: "1.2" }, t0)).toEqual({ ok: true });
      // Others see who has it; the holder sees it's theirs.
      expect(await hubSession(tx, tid, "bbbbbbbb", t0)).toMatchObject({ name: "Sky", mine: false, info: { fw: "1.2" } });
      expect((await hubSession(tx, tid, "aaaaaaaa", t0))!.mine).toBe(true);
      // A second page is refused while the first checks in.
      const held = await claimHub(tx, tid, "bbbbbbbb", grady, null, new Date(t0.getTime() + 5000));
      expect(held).toMatchObject({ ok: false, reason: "held", holder: { name: "Sky" } });
      // An admin kicks the holder: it's told so, and the admin's page can take over.
      expect(await kickHub(tx, tid, "Grady")).toBe("Sky");
      expect(await hubSession(tx, tid, null, t0)).toBeNull();
      expect(await claimHub(tx, tid, "aaaaaaaa", sky, null, t0)).toEqual({ ok: false, reason: "kicked", by: "Grady" });
      expect(await claimHub(tx, tid, "bbbbbbbb", grady, null, t0)).toEqual({ ok: true });
      // Releasing frees it at once; going silent frees it after a while.
      await releaseHub(tx, tid, "bbbbbbbb");
      expect(await hubSession(tx, tid, null, t0)).toBeNull();
      expect(await claimHub(tx, tid, "cccccccc", sky, null, t0)).toEqual({ ok: true });
      const later = new Date(t0.getTime() + HUB_SESSION_STALE_MS + 1000);
      expect(await hubSession(tx, tid, null, later)).toBeNull();
      expect(await claimHub(tx, tid, "dddddddd", grady, null, later)).toEqual({ ok: true });
    });
  });
});

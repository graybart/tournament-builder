// Site-wide settings (one row). No "server-only" so scripts and tests can use it.
import { eq } from "drizzle-orm";
import type { Tx } from "./client";
import { DEFAULT_SITE_SETTINGS, siteSettings, type SiteSettings } from "./schema";

type Reader = Pick<Tx, "select">;

export async function getSiteSettings(db: Reader): Promise<SiteSettings> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.id, 1));
  return { ...DEFAULT_SITE_SETTINGS, ...(row?.settings ?? {}) };
}

export async function saveSiteSettings(tx: Tx, settings: SiteSettings) {
  await tx
    .insert(siteSettings)
    .values({ id: 1, settings })
    .onConflictDoUpdate({ target: siteSettings.id, set: { settings, updatedAt: new Date() } });
}

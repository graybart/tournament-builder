import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { tournaments } from "@/db/schema";

/** Shown when an action is refused because the tournament is locked for event day. */
export const LOCKED_MESSAGE = "The schedule and format are locked for event day. Unlock them in Settings → Event-day lock to make this change.";

/**
 * Event-day lock: blocks changes to the schedule, format, teams, courts and divisions so nothing
 * moves by accident. Score reporting, Swiss draws, bracket lines and scoreboard (hub) overrides
 * still work.
 */
export async function isLocked(tid: number): Promise<boolean> {
  const [t] = await db.select({ settings: tournaments.settings }).from(tournaments).where(eq(tournaments.id, tid));
  return !!t?.settings.locked;
}

import "server-only";
import { eq, sql } from "drizzle-orm";
import type { Tx } from "./client";
import { tournaments } from "./schema";

/** Record that a tournament changed. Public pages poll `revision` to know when to refetch. */
export async function bump(tx: Tx, tournamentId: number) {
  await tx
    .update(tournaments)
    .set({ revision: sql`${tournaments.revision} + 1`, updatedAt: new Date() })
    .where(eq(tournaments.id, tournamentId));
}

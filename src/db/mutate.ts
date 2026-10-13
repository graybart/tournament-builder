import "server-only";
import { eq, sql } from "drizzle-orm";
import type { Tx } from "./client";
import { tournaments } from "./schema";
import { propagateBrackets } from "./brackets";

/**
 * Record that a tournament changed. Public pages poll `revision` to know when to refetch.
 * Also brings brackets up to date, since almost any change (scores, pool order, settings,
 * team edits) can move a seed or a winner.
 */
export async function bump(tx: Tx, tournamentId: number) {
  await propagateBrackets(tx, tournamentId);
  await tx
    .update(tournaments)
    .set({ revision: sql`${tournaments.revision} + 1`, updatedAt: new Date() })
    .where(eq(tournaments.id, tournamentId));
}

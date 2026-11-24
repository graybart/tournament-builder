// Court scoreboard feeds: devices push the board's state; viewers and score entry read it.
import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "./client";
import { courtBoards, courts, tournaments } from "./schema";
import type { BoardState } from "@/lib/board";

export interface BoardView {
  courtId: number;
  state: BoardState;
  receivedAt: string;
}

/** Store a device's update. Returns false when the key matches no court. */
export async function saveBoardByKey(key: string, state: BoardState): Promise<{ courtId: number } | null> {
  if (!key || key.length < 12) return null;
  const [court] = await db.select({ id: courts.id, tournamentId: courts.tournamentId, key: courts.boardKey }).from(courts).where(eq(courts.boardKey, key));
  if (!court || court.key !== key) return null;
  await saveBoard(court.tournamentId, court.id, state);
  return { courtId: court.id };
}

/** Store a court's board state (devices and the admin simulator both end up here). */
export async function saveBoard(tournamentId: number, courtId: number, state: BoardState) {
  await db
    .insert(courtBoards)
    .values({ courtId, tournamentId, state, receivedAt: new Date() })
    .onConflictDoUpdate({ target: courtBoards.courtId, set: { state, receivedAt: sql`now()` } });
}

export async function clearBoard(tournamentId: number, courtId: number) {
  await db.delete(courtBoards).where(and(eq(courtBoards.courtId, courtId), eq(courtBoards.tournamentId, tournamentId)));
}

/** All board states for a tournament (by slug, for the public site). */
export async function getBoardsBySlug(slug: string): Promise<BoardView[] | null> {
  const [t] = await db.select({ id: tournaments.id, settings: tournaments.settings }).from(tournaments).where(eq(tournaments.slug, slug));
  if (!t) return null;
  return t.settings.liveScoreboards ? getBoards(t.id) : [];
}

export async function getBoards(tournamentId: number): Promise<BoardView[]> {
  const rows = await db.select().from(courtBoards).where(eq(courtBoards.tournamentId, tournamentId));
  return rows.map((r) => ({ courtId: r.courtId, state: r.state, receivedAt: r.receivedAt.toISOString() }));
}

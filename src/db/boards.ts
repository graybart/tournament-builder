// Court scoreboards for viewers and score entry (written by db/hub.ts from the USB hub).
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "./client";
import { courtBoards, tournaments } from "./schema";
import type { BoardState } from "@/lib/board";

export interface BoardView {
  courtId: number;
  /** HOME/GUEST points and the derived finished sets (left = HOME). */
  state: BoardState;
  /** Last time the court's unit was heard from. */
  receivedAt: string;
  /** The match the console is scoring, if any. */
  matchId: number | null;
  /** HOME is the match's team A. */
  homeIsA: boolean;
}

/** All board states for a tournament (by slug, for the public site). */
export async function getBoardsBySlug(slug: string): Promise<BoardView[] | null> {
  const [t] = await db.select({ id: tournaments.id, settings: tournaments.settings }).from(tournaments).where(eq(tournaments.slug, slug));
  if (!t) return null;
  return t.settings.liveScoreboards ? getBoards(t.id) : [];
}

export async function getBoards(tournamentId: number): Promise<BoardView[]> {
  const rows = await db.select().from(courtBoards).where(eq(courtBoards.tournamentId, tournamentId));
  return rows.map((r) => ({ courtId: r.courtId, state: r.state, receivedAt: r.receivedAt.toISOString(), matchId: r.matchId, homeIsA: r.homeIsA }));
}

// Court scoreboards for viewers and score entry (written by db/hub.ts from the USB hub).
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "./client";
import { courtBoards, matches, tournaments } from "./schema";
import type { BoardState } from "@/lib/board";

export interface BoardView {
  courtId: number;
  /** HOME/GUEST points and the derived finished sets (left = HOME). */
  state: BoardState;
  /** Last time the court's unit was heard from. */
  receivedAt: string;
  /** The match the console is scoring, if any. */
  matchId: number | null;
  /** Per set: HOME was the match's team A (missing sets keep the previous set's sides). */
  sides: boolean[];
}

/** All board states for a tournament (by slug, for the public site). */
export async function getBoardsBySlug(slug: string): Promise<BoardView[] | null> {
  const [t] = await db.select({ id: tournaments.id, settings: tournaments.settings }).from(tournaments).where(eq(tournaments.slug, slug));
  if (!t) return null;
  return t.settings.liveScoreboards ? getBoards(t.id) : [];
}

export async function getBoards(tournamentId: number): Promise<BoardView[]> {
  const rows = await db
    .select({ b: courtBoards, sides: matches.homeSides })
    .from(courtBoards)
    .leftJoin(matches, eq(matches.id, courtBoards.matchId))
    .where(eq(courtBoards.tournamentId, tournamentId));
  return rows.map(({ b, sides }) => ({ courtId: b.courtId, state: b.state, receivedAt: b.receivedAt.toISOString(), matchId: b.matchId, sides: sides ?? [] }));
}

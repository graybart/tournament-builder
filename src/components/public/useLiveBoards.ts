"use client";

import { freshBoard, type LiveBoard } from "@/components/useBoards";
import { boardForTeams } from "@/lib/board";
import type { SnapMatch } from "@/lib/snapshot";
import { useLive } from "./LiveProvider";

/**
 * Live court scoreboards for public pages. They come with the page's regular update poll (every
 * 3 s while a court is reporting). A court not heard from for 15 s counts as not live.
 */
export function useLiveBoards() {
  const { liveBoards } = useLive();
  const board = (courtId: number | null | undefined): LiveBoard | null => freshBoard(liveBoards, courtId);
  /** The live score for this match (as team A/B), when its court's scoreboard is on it. */
  const forMatch = (m: SnapMatch): LiveBoard | null => {
    if (m.status === "final") return null;
    const b = board(m.courtId);
    return b && b.matchId === m.id ? { ...b, state: boardForTeams(b.state, b.homeIsA) } : null;
  };
  return { board, forMatch };
}

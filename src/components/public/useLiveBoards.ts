"use client";

import { freshBoard, useBoards, type LiveBoard } from "@/components/useBoards";
import { useLive } from "./LiveProvider";

/** Live court boards for public pages (only polls while some board is reporting). */
export function useLiveBoards() {
  const { snap, boardsLive } = useLive();
  const boards = useBoards(snap.tournament.slug, boardsLive);
  return { boards, board: (courtId: number | null | undefined): LiveBoard | null => (boardsLive ? freshBoard(boards, courtId) : null) };
}

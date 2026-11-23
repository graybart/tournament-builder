"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { courts } from "@/db/schema";
import { clearBoard, saveBoard } from "@/db/boards";
import { newBoardKey, parseBoardPayload, type BoardState } from "@/lib/board";
import { requireAdmin } from "@/lib/session";

/** Create, replace or remove a court's scoreboard device key. */
export async function setBoardKeyAction(tid: number, courtId: number, mode: "new" | "remove") {
  await requireAdmin();
  await db
    .update(courts)
    .set({ boardKey: mode === "new" ? newBoardKey() : null })
    .where(and(eq(courts.id, courtId), eq(courts.tournamentId, tid)));
  revalidatePath(`/admin/t/${tid}/boards`);
}

/** Simulator: write a board state as if the court's device had sent it. */
export async function simulateBoardAction(tid: number, courtId: number, state: BoardState): Promise<{ ok: boolean; message?: string }> {
  await requireAdmin();
  const parsed = parseBoardPayload(state);
  if (!parsed.ok) return { ok: false, message: parsed.error };
  const [c] = await db.select({ id: courts.id }).from(courts).where(and(eq(courts.id, courtId), eq(courts.tournamentId, tid)));
  if (!c) return { ok: false, message: "Court not found." };
  await saveBoard(tid, courtId, parsed.state);
  return { ok: true };
}

export async function clearBoardAction(tid: number, courtId: number) {
  await requireAdmin();
  await clearBoard(tid, courtId);
}

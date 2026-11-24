"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { courts } from "@/db/schema";
import { clearBoard, saveBoard } from "@/db/boards";
import { newBoardKey, parseBoardPayload, type BoardState } from "@/lib/board";
import { requireAdmin } from "@/lib/session";
import { normalizeScoreLink } from "@/lib/scoreLink";
import { bump } from "@/db/mutate";
import type { Tx } from "@/db/client";

/** Create, replace or remove a court's scoreboard device key. */
export async function setBoardKeyAction(tid: number, courtId: number, mode: "new" | "remove") {
  await requireAdmin();
  await db
    .update(courts)
    .set({ boardKey: mode === "new" ? newBoardKey() : null })
    .where(and(eq(courts.id, courtId), eq(courts.tournamentId, tid)));
  revalidatePath(`/admin/t/${tid}/advanced`);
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

/** A court's stream link or live-score link. Empty clears it. */
export async function setCourtLinkAction(tid: number, courtId: number, kind: "stream" | "score", raw: string): Promise<{ ok: boolean; message: string }> {
  await requireAdmin();
  const v = raw.trim();
  let value: string | null = null;
  if (v) {
    value = kind === "score" ? normalizeScoreLink(v) : safeHttp(v);
    if (!value) return { ok: false, message: kind === "score" ? "Enter a Scoreboard app display code (8 letters/numbers) or an http(s) link." : "Enter an http(s) link." };
  }
  const updated = await db.transaction(async (tx) => {
    const rows = await tx
      .update(courts)
      .set(kind === "stream" ? { streamUrl: value } : { scoreUrl: value })
      .where(and(eq(courts.id, courtId), eq(courts.tournamentId, tid)))
      .returning({ id: courts.id });
    if (rows.length) await bump(tx as unknown as Tx, tid); // public pages pick up the change
    return rows.length;
  });
  if (!updated) return { ok: false, message: "Court not found." };
  revalidatePath(`/admin/t/${tid}/advanced`);
  const what = kind === "stream" ? "Stream link" : "Live score link";
  return { ok: true, message: value ? `${what} saved.` : `${what} removed.` };
}

function safeHttp(v: string): string | null {
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

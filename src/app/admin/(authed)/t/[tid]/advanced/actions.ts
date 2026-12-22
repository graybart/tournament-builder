"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { courts } from "@/db/schema";
import { requireAdmin } from "@/lib/session";
import { normalizeScoreLink } from "@/lib/scoreLink";
import { bump } from "@/db/mutate";
import type { Tx } from "@/db/client";

/** A court's stream link or live-score link. Empty clears it. */
export async function setCourtLinkAction(tid: number, courtId: number, kind: "stream" | "score", raw: string): Promise<{ ok: boolean; message: string }> {
  await requireAdmin(tid);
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

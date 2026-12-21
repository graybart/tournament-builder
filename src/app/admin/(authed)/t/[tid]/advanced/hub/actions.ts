"use server";

import { revalidatePath } from "next/cache";
import { db, type Tx } from "@/db/client";
import { bump } from "@/db/mutate";
import { confirmResult, dismissAlert, refreshCourt, setCourtMatch, setHubCourt, swapSides } from "@/db/hub";
import { VersionConflict } from "@/db/scores";
import { requireAdmin } from "@/lib/session";
import type { SetScore } from "@/engine/types";

type Result = { ok: boolean; message: string };

async function run(tid: number, fn: (tx: Tx) => Promise<string>, publicChange = true): Promise<Result> {
  await requireAdmin();
  try {
    const message = await db.transaction(async (tx) => {
      const m = await fn(tx as unknown as Tx);
      if (publicChange) await bump(tx as unknown as Tx, tid);
      return m;
    });
    revalidatePath(`/admin/t/${tid}`, "layout");
    return { ok: true, message };
  } catch (e) {
    if (e instanceof VersionConflict) return { ok: false, message: "Someone else changed this match. Check it and try again." };
    return { ok: false, message: e instanceof Error ? e.message : "Something went wrong." };
  }
}

/** Point a court's scoreboard at a match (null = automatic). `moveScores` takes the recorded points along. */
export async function setCourtMatchAction(tid: number, courtId: number, matchId: number | null, moveScores: boolean) {
  return run(tid, async (tx) => {
    await setCourtMatch(tx, tid, courtId, matchId, moveScores);
    return matchId === null ? "Court back to automatic." : moveScores ? "Scoreboard moved to that match, with its points." : "Scoreboard moved to that match.";
  });
}

export async function swapSidesAction(tid: number, courtId: number) {
  return run(tid, async (tx) => {
    await swapSides(tx, tid, courtId);
    await refreshCourt(tx, tid, courtId);
    return "Sides swapped.";
  });
}

export async function confirmResultAction(tid: number, matchId: number, sets: SetScore[], expectedVersion: number) {
  const s = await requireAdmin();
  return run(tid, async (tx) => {
    await confirmResult(tx, tid, { matchId, sets, expectedVersion, actor: s.name });
    return "Result confirmed.";
  });
}

export async function setHubCourtAction(tid: number, courtId: number, hubCourt: number | null) {
  return run(
    tid,
    async (tx) => {
      if (hubCourt !== null && (!Number.isInteger(hubCourt) || hubCourt < 1 || hubCourt > 99)) throw new Error("Hub court # is a number from 1 to 99.");
      await setHubCourt(tx, tid, courtId, hubCourt);
      return hubCourt === null ? "Hub court cleared." : `Hub court ${hubCourt} saved.`;
    },
    false,
  );
}

export async function dismissAlertAction(tid: number, alertId: number) {
  return run(
    tid,
    async (tx) => {
      await dismissAlert(tx, tid, alertId);
      return "Dismissed.";
    },
    false,
  );
}

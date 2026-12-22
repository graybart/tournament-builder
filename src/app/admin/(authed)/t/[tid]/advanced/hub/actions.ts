"use server";

import { kickHub } from "@/db/hubSession";
import { revalidatePath } from "next/cache";
import { db, type Tx } from "@/db/client";
import { bump } from "@/db/mutate";
import { confirmResult, refreshCourt, setCourtMatch, setHubCourt, setMatchSide } from "@/db/hub";
import { dismissNotification } from "@/db/notifications";
import { VersionConflict } from "@/db/scores";
import { requireAdmin } from "@/lib/session";
import type { SetScore } from "@/engine/types";

type Result = { ok: boolean; message: string };

async function run(tid: number, fn: (tx: Tx) => Promise<string>, publicChange = true): Promise<Result> {
  await requireAdmin(tid);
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

/** Which team the scoreboard's HOME score is in one set (teams may change ends between sets). */
export async function setSetSideAction(tid: number, courtId: number | null, matchId: number, setIndex: number, homeIsTeamA: boolean) {
  return run(tid, async (tx) => {
    await setMatchSide(tx, tid, matchId, setIndex, homeIsTeamA);
    if (courtId) await refreshCourt(tx, tid, courtId);
    return `Set ${setIndex + 1}: sides saved.`;
  });
}

export async function confirmResultAction(tid: number, matchId: number, sets: SetScore[], expectedVersion: number) {
  const s = await requireAdmin(tid);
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

export async function dismissAlertAction(tid: number, key: string) {
  return run(
    tid,
    async (tx) => {
      await dismissNotification(tx, tid, key);
      return "Dismissed.";
    },
    false,
  );
}

/** Disconnect whoever has the USB hub open on another computer (they're told on their next check-in). */
export async function kickHubAction(tid: number): Promise<Result> {
  const s = await requireAdmin(tid);
  const name = await db.transaction((tx) => kickHub(tx as unknown as Tx, tid, s.name));
  return { ok: true, message: name ? `Disconnected ${name}’s computer from the hub. You can connect it here now.` : "Nobody had the hub connected." };
}

"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, type Tx } from "@/db/client";
import { bump } from "@/db/mutate";
import { ScheduleError } from "@/db/schedule";
import { decodeSlot } from "@/lib/slots";
import { divisionFromForm } from "@/lib/division";
import {
  setSlot,
  createBracketStage,
  createSwissStage,
  deleteLastSwissRound,
  deleteStage,
  generateSwissRound,
  reseedBracket,
  reseedSwiss,
  resolveReview,
  setSeed,
  unpinTeams,
} from "@/db/brackets";
import { requireAdmin } from "@/lib/session";
import { clearSnapshots } from "@/db/snapshots";
import { clamp, intOr, str, withFlash } from "@/lib/util";
import { DEFAULT_BEST_OF_3, type MatchFormat } from "@/engine/types";

const FORMATS: Record<string, MatchFormat> = {
  bo3: DEFAULT_BEST_OF_3,
  bo3_25: { mode: "best_of", sets: 3, targets: [25, 25, 25], winBy: 2 },
  one25: { mode: "best_of", sets: 1, targets: [25], winBy: 2 },
  two25: { mode: "fixed_sets", sets: 2, targets: [25, 25], winBy: 2 },
};

async function run(formData: FormData, fn: (tx: Tx, tid: number, actor: string) => Promise<string>) {
  const session = await requireAdmin();
  const tid = intOr(formData.get("tid"), 0);
  let msg: string;
  let kind: "ok" | "error" = "ok";
  try {
    msg = await db.transaction(async (tx) => {
      const m = await fn(tx, tid, session.name);
      await bump(tx, tid);
      return m;
    });
  } catch (e) {
    if (!(e instanceof ScheduleError)) throw e;
    msg = e.message;
    kind = "error";
  }
  revalidatePath(`/admin/t/${tid}`, "layout");
  const anchor = str(formData.get("anchor"));
  redirect(withFlash(`/admin/t/${tid}/brackets`, msg, kind) + (anchor ? `#${anchor}` : ""));
}

export async function createBracketForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const from = clamp(intOr(formData.get("from"), 1), 1, 64);
    const to = clamp(intOr(formData.get("to"), from), from, 64);
    await clearSnapshots(tx, tid);
    const res = await createBracketStage(tx, tid, {
      name: str(formData.get("name")),
      sourceStageId: intOr(formData.get("sourceStageId"), 0),
      entry: { from, to, bestOfNext: clamp(intOr(formData.get("bestOfNext"), 0), 0, 64) || undefined },
      thirdPlace: formData.get("thirdPlace") === "on",
      format: FORMATS[str(formData.get("format"))] ?? DEFAULT_BEST_OF_3,
      seeding: str(formData.get("seeding")) === "ranked" ? "ranked" : "fixed",
    });
    return `Created ${res.stage.name}: ${res.entrants} teams, ${res.matchCount} matches placed on courts.`;
  });
}

export async function reseedForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const reset = formData.get("reset") === "1";
    await reseedBracket(tx, tid, intOr(formData.get("stageId"), 0), reset);
    return reset ? "All seeds reset to current standings." : "Seeds updated from current standings (hand-set seeds kept).";
  });
}

export async function setSeedForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const team = intOr(formData.get("teamId"), 0);
    await setSeed(tx, tid, intOr(formData.get("stageId"), 0), intOr(formData.get("seed"), 0), team || null);
    return `Seed ${intOr(formData.get("seed"), 0)} set by hand.`;
  });
}

export async function setSlotForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const slot = decodeSlot(str(formData.get("slot")));
    if (!slot) throw new ScheduleError("Pick a place.");
    const seed = intOr(formData.get("seed"), 0);
    const swapped = await setSlot(tx, tid, intOr(formData.get("stageId"), 0), seed, slot);
    return swapped ? `Seed ${seed} and seed ${swapped} swapped places.` : `Seed ${seed} updated.`;
  });
}

export async function deleteStageForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    await clearSnapshots(tx, tid);
    await deleteStage(tx, tid, intOr(formData.get("stageId"), 0));
    return "Deleted.";
  });
}

export async function reviewForm(formData: FormData) {
  await run(formData, async (tx, tid, actor) => {
    const action = str(formData.get("action")) === "accept" ? "accept" : "keep";
    await resolveReview(tx, tid, intOr(formData.get("matchId"), 0), action, actor);
    return action === "accept" ? "Scores cleared; the bracket filled in the correct teams." : "Kept as played; teams pinned.";
  });
}

export async function unpinForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    await unpinTeams(tx, tid, intOr(formData.get("matchId"), 0));
    return "Teams are automatic again.";
  });
}

export async function createSwissForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const div = await divisionFromForm(formData, tid);
    if (!div) throw new ScheduleError("No division.");
    const s = await createSwissStage(tx, tid, {
      divisionId: div.id,
      rounds: clamp(intOr(formData.get("rounds"), 3), 1, 10),
      format: FORMATS[str(formData.get("format"))] ?? FORMATS.two25!,
    });
    return `Created ${s.name}. Generate round 1 when pool play is final.`;
  });
}

export async function swissRoundForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    await clearSnapshots(tx, tid);
    const r = await generateSwissRound(tx, tid, intOr(formData.get("stageId"), 0), formData.get("force") === "on");
    return (
      `Round ${r.round}: ${r.matches} matches placed on courts.` +
      (r.bye ? " One team has a bye." : "") +
      (r.rematches ? ` ${r.rematches} rematch(es) couldn't be avoided.` : "")
    );
  });
}

export async function deleteSwissRoundForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    await clearSnapshots(tx, tid);
    const r = await deleteLastSwissRound(tx, tid, intOr(formData.get("stageId"), 0));
    return `Deleted Swiss round ${r}.`;
  });
}

export async function reseedSwissForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    await reseedSwiss(tx, tid, intOr(formData.get("stageId"), 0));
    return "Swiss starting order updated from pool standings.";
  });
}

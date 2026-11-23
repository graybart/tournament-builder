"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { bump } from "@/db/mutate";
import { ScheduleError } from "@/db/schedule";
import { bracketSeeds, matches, stages } from "@/db/schema";
import { placeOnCourts, reseedBracket, stageIn, stagesOf } from "@/db/brackets";
import { clearSnapshots } from "@/db/snapshots";
import {
  buildResolver,
  clearDivisionFormat,
  createSlotBracket,
  discardDraw,
  proposeDraw,
  publishDraw,
  setDrawPairs,
  setWorkSource,
  startDrawSwiss,
} from "@/db/format";
import { createGtClassic, GT_TIMES, type GtTimeKey } from "@/db/presets";
import { divisionFromForm } from "@/lib/division";
import { requireAdmin } from "@/lib/session";
import { decodeSlot, decodeSource } from "@/lib/slots";
import { formatFromForm } from "@/lib/formats";
import { clamp, intOr, str, withFlash } from "@/lib/util";
import type { BracketSlot, BracketStageConfig, SwissStageConfig, TiebreakerKey } from "@/engine/types";

async function run(formData: FormData, fn: (tx: Tx, tid: number) => Promise<string>) {
  await requireAdmin();
  const tid = intOr(formData.get("tid"), 0);
  let msg: string;
  let kind: "ok" | "error" = "ok";
  try {
    msg = await db.transaction(async (tx) => {
      const m = await fn(tx, tid);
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
  redirect(withFlash(`/admin/t/${tid}/format`, msg, kind) + (anchor ? `#${anchor}` : ""));
}

const stageId = (fd: FormData) => intOr(fd.get("stageId"), 0);

// ---------- easy modes ----------

export async function gtClassicForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const div = await divisionFromForm(formData, tid);
    if (!div) throw new ScheduleError("Add a division first.");
    const courtIds = Array.from({ length: 6 }, (_, i) => intOr(formData.get(`court${i + 1}`), 0)).filter((x) => x > 0);
    if (new Set(courtIds).size !== courtIds.length) throw new ScheduleError("Pick six different courts.");
    const times: Partial<Record<GtTimeKey, string>> = {};
    for (const k of Object.keys(GT_TIMES) as GtTimeKey[]) {
      const v = str(formData.get(`time_${k}`));
      if (/^\d{2}:\d{2}$/.test(v)) times[k] = v;
    }
    await clearSnapshots(tx, tid);
    const out = await createGtClassic(tx, tid, {
      divisionId: div.id,
      courtIds: courtIds.length === 6 ? courtIds : undefined,
      times,
      poolEvery: clamp(intOr(formData.get("poolEvery"), 45), 15, 120),
      avoidRematches: formData.get("avoidRematches") === "on",
      replace: formData.get("replace") === "on",
    });
    return `Built ${out.stages.join(", ")}. Swiss round 1 is on the schedule.`;
  });
}

export async function clearFormatForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const div = await divisionFromForm(formData, tid);
    if (!div) throw new ScheduleError("No division.");
    await clearSnapshots(tx, tid);
    await clearDivisionFormat(tx, tid, div.id);
    return "Removed the schedule and every stage after pool play.";
  });
}

// ---------- Swiss draws ----------

export async function startSwissForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const n = await startDrawSwiss(tx, tid, stageId(formData));
    return `Round 1 scheduled (${n} matches).`;
  });
}

export async function drawForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const g = formData.get("group");
    const d = await proposeDraw(tx, tid, stageId(formData), {
      groupIndex: g === null || g === "" ? undefined : Number(g),
      force: formData.get("force") === "on",
    });
    const rem = d.groups.reduce((n, x) => n + x.rematches, 0);
    return `Round ${d.round} drawn${rem ? ` — ${rem} rematch${rem > 1 ? "es" : ""} couldn't be avoided` : ""}. Check it, then publish.`;
  });
}

export async function setPairsForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const group = intOr(formData.get("group"), 0);
    const count = intOr(formData.get("pairs"), 0);
    const pairs: [number, number][] = [];
    for (let i = 0; i < count; i++) pairs.push([intOr(formData.get(`a${i}`), 0), intOr(formData.get(`b${i}`), 0)]);
    const d = await setDrawPairs(tx, tid, stageId(formData), group, pairs);
    return d.groups[group]!.rematches ? "Saved — note this draw has a rematch." : "Draw updated.";
  });
}

export async function publishDrawForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const r = await publishDraw(tx, tid, stageId(formData));
    return `Round ${r.round} published: ${r.matches} matches on the schedule.`;
  });
}

export async function discardDrawForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    await discardDraw(tx, tid, stageId(formData));
    return "Draw discarded.";
  });
}

// ---------- custom builder ----------

const TB: TiebreakerKey[] = ["matchWinPct", "matchWins", "setsWon", "setRatio", "setPct", "pointRatio", "pointDiff", "headToHead"];
const tiebreakers = (v: string) => v.split(",").map((x) => x.trim()).filter((x): x is TiebreakerKey => (TB as string[]).includes(x));

export async function saveSwissForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const s = await stageIn(tx, tid, stageId(formData));
    if (s.type !== "swiss") throw new ScheduleError("Not a Swiss stage.");
    const cfg = structuredClone(s.config as SwissStageConfig);
    cfg.rounds = clamp(intOr(formData.get("rounds"), cfg.rounds), 1, 12);
    const elim = intOr(formData.get("eliminate"), 0);
    cfg.eliminateAtLosses = elim > 0 ? elim : null;
    cfg.avoidRematches = formData.get("avoidRematches") === "on";
    cfg.ranking = {
      mode: formData.get("ranking") === "tiers" ? "tiers" : "standings",
      tiebreakers: (() => {
        const t = tiebreakers(str(formData.get("rankTiebreakers")));
        return t.length ? t : ["pointDiff", "setPct"];
      })(),
      separateFinalOpponents: formData.get("separate") === "on",
    };
    const tbs = tiebreakers(str(formData.get("tiebreakers")));
    if (tbs.length) cfg.tiebreakers = tbs;
    cfg.roundConfigs = Array.from({ length: cfg.rounds }, (_, r) => {
      const prev = cfg.roundConfigs?.[r];
      const useOwn = formData.get(`r${r}_own`) === "on";
      const waveCount = clamp(intOr(formData.get(`r${r}_waves`), prev?.waves?.length ?? 1), 1, 6);
      return {
        format: useOwn ? formatFromForm(formData, `r${r}_f_`, s.matchFormat) : null,
        waves: Array.from({ length: waveCount }, (_, w) => {
          const pw = prev?.waves?.[w];
          const p = `r${r}w${w}_`;
          const courts = formData.getAll(`${p}courts`).map(Number).filter((x) => x > 0);
          const refKind = str(formData.get(`${p}ref`));
          const refs =
            refKind.startsWith("wave:")
              ? (() => {
                  const [, rr, ww, res] = refKind.split(":");
                  return { kind: "wave" as const, round: Number(rr), wave: Number(ww), result: res === "winner" ? ("winner" as const) : ("loser" as const) };
                })()
              : refKind === "slots"
                ? pw?.refs?.kind === "slots"
                  ? pw.refs
                  : { kind: "slots" as const, slots: [] }
                : { kind: "none" as const };
          return {
            label: str(formData.get(`${p}label`)) || pw?.label || `${r + 1}${String.fromCharCode(65 + w)}`,
            schedule: { start: str(formData.get(`${p}start`)) || null, courtIds: courts },
            refs,
          };
        }),
      };
    });
    await tx.update(stages).set({ config: cfg }).where(eq(stages.id, s.id));
    return "Swiss settings saved. They apply to rounds drawn from now on.";
  });
}

/** Lines of a bracket: each line's source, plus guard, formats per round. */
export async function saveBracketForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const s = await stageIn(tx, tid, stageId(formData));
    if (s.type !== "bracket") throw new ScheduleError("Not a bracket.");
    const cfg = structuredClone(s.config as BracketStageConfig);
    const rows = await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, s.id));
    if (cfg.seeding !== "fixed") throw new ScheduleError("Line sources apply to fixed-line brackets.");
    const r = await buildResolver(tx, tid);
    for (const row of rows) {
      const slot = decodeSlot(str(formData.get(`line${row.seed}`)));
      if (!slot || JSON.stringify(slot) === JSON.stringify(row.slot)) continue;
      await tx
        .update(bracketSeeds)
        .set({ slot, source: "auto", label: r.label(slot, { divisionId: s.divisionId, defaultStageId: cfg.sourceStageId }) })
        .where(and(eq(bracketSeeds.stageId, s.id), eq(bracketSeeds.seed, row.seed)));
    }
    const guardLines = str(formData.get("guardLines"))
      .split(/[ ,]+/)
      .map(Number)
      .filter((n) => n >= 1 && n <= rows.length);
    cfg.rematchGuard = guardLines.length ? { lines: [...new Set(guardLines)], scope: formData.get("guardScope") === "pool" ? "pool" : "previous" } : null;
    // Stages these lines come from, for time estimates.
    const used = new Set<number>();
    for (const row of await tx.select().from(bracketSeeds).where(eq(bracketSeeds.stageId, s.id))) {
      const sl = row.slot as BracketSlot | null;
      if (!sl) continue;
      if ((sl.kind === "rank" || sl.kind === "bestOf") && sl.stageId) used.add(sl.stageId);
      if (sl.kind === "result") {
        const m = r.matches.find((x) => x.id === sl.matchId);
        if (m) used.add(m.stageId);
      }
      if (sl.kind === "place") {
        const st = r.stages.find((x) => x.type === "pool" && x.divisionId === s.divisionId);
        if (st) used.add(st.id);
      }
    }
    used.delete(s.id);
    cfg.dependsOn = [...used].filter((x) => x !== cfg.sourceStageId);
    // Per-round formats.
    const ms = await tx.select().from(matches).where(eq(matches.stageId, s.id));
    const rounds = Math.max(0, ...ms.map((m) => m.round));
    cfg.roundFormats = Array.from({ length: rounds }, (_, i) =>
      formData.get(`fr${i}_own`) === "on" ? formatFromForm(formData, `fr${i}_`, s.matchFormat) : null,
    );
    for (let i = 0; i < rounds; i++) {
      const unplayed = ms.filter((m) => m.round === i + 1 && m.status === "scheduled" && m.sets.length === 0).map((m) => m.id);
      if (unplayed.length) await tx.update(matches).set({ matchFormat: cfg.roundFormats[i] ?? null }).where(inArray(matches.id, unplayed));
    }
    await tx.update(stages).set({ config: cfg }).where(eq(stages.id, s.id));
    await reseedBracket(tx, tid, s.id, false);
    return `${s.name} saved.`;
  });
}

export async function setRefForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const id = intOr(formData.get("matchId"), 0);
    const stageIds = (await stagesOf(tx, tid)).map((s) => s.id);
    const [m] = await tx.select().from(matches).where(and(eq(matches.id, id), inArray(matches.stageId, stageIds)));
    if (!m) throw new ScheduleError("Match not found.");
    await setWorkSource(tx, m.id, decodeSource(str(formData.get("ref"))));
    await tx.update(matches).set({ overrides: { ...m.overrides, work: false } }).where(eq(matches.id, m.id));
    return "Ref updated.";
  });
}

export async function addBracketForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const div = await divisionFromForm(formData, tid);
    if (!div) throw new ScheduleError("No division.");
    const lines = clamp(intOr(formData.get("lines"), 8), 2, 64);
    const all = (await stagesOf(tx, tid)).filter((s) => s.divisionId === div.id);
    const source = all.find((s) => s.id === intOr(formData.get("source"), 0)) ?? all[0];
    if (!source) throw new ScheduleError("Add pool play first.");
    const rounds = intOr(formData.get("roundsToPlay"), 0);
    const fmt = formatFromForm(formData, "f_", { mode: "best_of", sets: 3, targets: [25, 25, 15], winBy: 2 });
    // Start with placeholder lines (division seeds); change each line's source below.
    const slots: BracketSlot[] = Array.from({ length: lines }, (_, i) => ({ kind: "seed", seed: i + 1 }));
    await clearSnapshots(tx, tid);
    const b = await createSlotBracket(tx, tid, {
      divisionId: div.id,
      name: str(formData.get("name")) || "Bracket",
      lines: slots,
      format: fmt,
      thirdPlace: formData.get("thirdPlace") === "on",
      roundsToPlay: rounds > 0 ? rounds : null,
      sourceStageId: source.id,
    });
    await placeOnCourts(tx, tid, b.matchIds);
    return `${b.stage.name} added with ${lines} lines. Set where each line comes from below.`;
  });
}

export async function addSwissForm(formData: FormData) {
  await run(formData, async (tx, tid) => {
    const div = await divisionFromForm(formData, tid);
    if (!div) throw new ScheduleError("No division.");
    const from = clamp(intOr(formData.get("from"), 1), 1, 256);
    const to = clamp(intOr(formData.get("to"), 16), from + 1, 256);
    const rounds = clamp(intOr(formData.get("rounds"), 3), 1, 12);
    const waves = clamp(intOr(formData.get("waves"), 1), 1, 6);
    const all = await stagesOf(tx, tid);
    const fmt = formatFromForm(formData, "f_", { mode: "best_of", sets: 3, targets: [25, 25, 15], winBy: 2 });
    const cfg: SwissStageConfig = {
      rounds,
      tiebreakers: ["matchWins", "pointDiff", "setPct"],
      entry: Array.from({ length: to - from + 1 }, (_, i) => ({ kind: "seed", seed: from + i })),
      pairing: "draw",
      round1: formData.get("round1") === "standings" ? "standings" : "fold",
      eliminateAtLosses: intOr(formData.get("eliminate"), 0) || null,
      avoidRematches: true,
      roundConfigs: Array.from({ length: rounds }, (_, r) => ({
        waves: Array.from({ length: r === 0 ? waves : Math.min(waves, 2) }, (_, w) => ({ label: `${r + 1}${String.fromCharCode(65 + w)}` })),
      })),
      ranking: { mode: formData.get("ranking") === "standings" ? "standings" : "tiers", tiebreakers: ["pointDiff", "setPct"], separateFinalOpponents: true },
    };
    await tx.insert(stages).values({
      divisionId: div.id,
      type: "swiss",
      name: str(formData.get("name")) || "Swiss",
      sortOrder: Math.max(0, ...all.map((s) => s.sortOrder)) + 1,
      matchFormat: fmt,
      config: cfg,
    });
    return "Swiss stage added. Set courts and times per wave, then start round 1.";
  });
}

"use server";

import { clubMismatches } from "@/lib/clubCheck";
import { normalizeHome } from "@/lib/homeBlocks";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray, max, sql } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { courts, divisions, matches, pools, poolTeams, stages, teams, tournaments } from "@/db/schema";
import { bump } from "@/db/mutate";
import { getSiteSettings, saveSiteSettings } from "@/db/site";
import { requireAdmin } from "@/lib/session";
import { isSiteAdmin } from "@/db/accounts";
import { LOCKED_MESSAGE, isLocked } from "@/lib/lock";
import { divisionFromForm } from "@/lib/division";
import { createDivision, deleteDivision, matchDivision } from "@/db/divisions";
import { recomputeEstimates, ScheduleError } from "@/db/schedule";
import { clamp, intOr, slugify, str, withFlash } from "@/lib/util";
import { parseTeamList } from "@/engine/csv";
import { orderBySeed, poolName, poolSizes, snakeDistribute } from "@/engine/pools";
import {
  TIEBREAKER_LABELS,
  type MatchFormat,
  type PoolStageConfig,
  type TiebreakerKey,
  type TournamentFormat,
} from "@/engine/types";

// ---------- helpers ----------

async function ctx(formData: FormData) {
  const tid = intOr(formData.get("tid"), 0);
  await requireAdmin(tid);
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, tid));
  if (!t) redirect(withFlash("/admin", "Tournament not found.", "error"));
  return t;
}

async function poolStageOf(tx: Tx | typeof db, tid: number, divisionId: number) {
  const [row] = await tx
    .select({ stage: stages })
    .from(stages)
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(and(eq(divisions.tournamentId, tid), eq(divisions.id, divisionId), eq(stages.type, "pool")))
    .orderBy(asc(stages.sortOrder))
    .limit(1);
  return row?.stage ?? null;
}

/** The pool stage of the division a form is about (its `div` field, else the current division). */
async function formDivision(formData: FormData, tid: number, path: string) {
  const div = await divisionFromForm(formData, tid);
  if (!div) done(path, "This tournament has no division.", "error");
  const stage = await poolStageOf(db, tid, div.id);
  return { div, stage };
}

async function poolScheduleExists(stageId: number) {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(matches).where(eq(matches.stageId, stageId));
  return (row?.n ?? 0) > 0;
}

function done(path: string, msg: string, kind: "ok" | "error" = "ok"): never {
  revalidatePath(path);
  redirect(withFlash(path, msg, kind));
}

const LOCKED_MSG = "The pool schedule already exists. Clear it on the Schedule tab before changing pool membership.";

// ---------- tournament settings ----------

export async function updateTournament(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}`;
  if (t.settings.locked) done(path, LOCKED_MESSAGE, "error");
  const name = str(formData.get("name"));
  const startDate = str(formData.get("startDate"));
  if (!name || !startDate) done(path, "Name and start date are required.", "error");

  await db.transaction(async (tx) => {
    await tx
      .update(tournaments)
      .set({
        name,
        venue: str(formData.get("venue")),
        startDate,
        endDate: str(formData.get("endDate")) || startDate,
        about: str(formData.get("about")).slice(0, 20_000),
        settings: {
          ...t.settings,
          multiDivision: formData.get("multiDivision") === "on",
          format: (str(formData.get("format")) as TournamentFormat) || t.settings.format,
          advanceBestThirds: formData.get("advanceBestThirds") === "on",
        },
      })
      .where(eq(tournaments.id, t.id));
    await bump(tx, t.id);
  });
  done(path, "Settings saved.");
}

/**
 * The "Public site" section: this tournament's link name and logo, plus site-wide settings
 * (stale warning, default match length) that apply to every tournament.
 */
export async function updatePublicSite(formData: FormData) {
  const t = await ctx(formData);
  const siteAdmin = isSiteAdmin((await requireAdmin(t.id)).account);
  const path = `/admin/t/${t.id}`;
  const slug = slugify(str(formData.get("slug")) || t.name);
  const [clash] = await db
    .select({ id: tournaments.id })
    .from(tournaments)
    .where(and(eq(tournaments.slug, slug), sql`${tournaments.id} <> ${t.id}`));
  if (clash) done(path, `The link name "${slug}" is used by another tournament.`, "error");
  await db.transaction(async (tx) => {
    await tx.update(tournaments).set({ slug, logoUrl: safeUrl(str(formData.get("logoUrl"))) }).where(eq(tournaments.id, t.id));
    const before = await getSiteSettings(tx);
    // Site-wide settings are for owners and site admins; a tournament admin's form doesn't show them.
    if (!siteAdmin) return void (await bump(tx, t.id));
    const next = {
      defaultMatchMinutes: clamp(intOr(formData.get("defaultMatchMinutes"), before.defaultMatchMinutes), 5, 600),
      staleAfterMinutes: clamp(intOr(formData.get("staleAfterMinutes"), before.staleAfterMinutes), 1, 60),
    };
    await saveSiteSettings(tx, next);
    if (next.defaultMatchMinutes !== before.defaultMatchMinutes || next.staleAfterMinutes !== before.staleAfterMinutes) {
      // Every tournament's estimates and public pages depend on these.
      const all = await tx.select({ id: tournaments.id }).from(tournaments);
      for (const x of all) {
        if (next.defaultMatchMinutes !== before.defaultMatchMinutes) await recomputeEstimates(tx, x.id);
        await bump(tx, x.id);
      }
    } else await bump(tx, t.id);
  });
  done(`${path}#public-site`, "Public site settings saved.");
}

/** Save the public home page layout (Settings → Home page). Allowed while locked: it doesn't touch the schedule. */
export async function updateHomePage(formData: FormData) {
  const t = await ctx(formData);
  let raw: unknown;
  try {
    raw = JSON.parse(str(formData.get("homeJson")) || "null");
  } catch {
    done(`/admin/t/${t.id}#home-page`, "Couldn't read the home page layout. Nothing was saved.", "error");
  }
  const home = raw === null ? undefined : normalizeHome(raw);
  await db.transaction(async (tx) => {
    await tx.update(tournaments).set({ settings: { ...t.settings, home } }).where(eq(tournaments.id, t.id));
    await bump(tx, t.id);
  });
  revalidatePath(`/admin/t/${t.id}`, "layout");
  done(`/admin/t/${t.id}#home-page`, home ? "Home page saved." : "Home page reset to the default layout.");
}

/** Event-day lock on/off (see lib/lock). */
export async function updateLock(formData: FormData) {
  const t = await ctx(formData);
  const locked = formData.get("locked") === "on";
  await db.update(tournaments).set({ settings: { ...t.settings, locked } }).where(eq(tournaments.id, t.id));
  revalidatePath(`/admin/t/${t.id}`, "layout");
  done(
    `/admin/t/${t.id}#lock`,
    locked ? "Locked for event day. Scores, Swiss draws, bracket lines and scoreboard overrides still work." : "Unlocked: the schedule, format and teams can be changed again.",
  );
}

/** Advanced features on/off. Turning one off hides it from viewers; its per-court setup is kept. */
export async function updateAdvancedFeatures(formData: FormData) {
  const t = await ctx(formData);
  const streamLinks = formData.get("streamLinks") === "on";
  const liveScoreboards = formData.get("liveScoreboards") === "on";
  const autoLive = formData.get("autoLive") === "on";
  const hubScorers = formData.get("hubScorers") === "on";
  await db.transaction(async (tx) => {
    await tx.update(tournaments).set({ settings: { ...t.settings, streamLinks, liveScoreboards, autoLive, hubScorers } }).where(eq(tournaments.id, t.id));
    await bump(tx, t.id);
  });
  revalidatePath(`/admin/t/${t.id}`, "layout");
  const on = [streamLinks && "stream links", liveScoreboards && "live scoreboards"].filter(Boolean);
  done(`/admin/t/${t.id}#advanced`, on.length ? `Advanced features on: ${on.join(" and ")}. Set them up on the Advanced Features tab.` : "Advanced features are off.");
}

/** Only http(s) links are kept; anything else becomes empty. */
function safeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
  } catch {
    return "";
  }
}

export async function updateCourts(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}`;
  if (t.settings.locked) done(path, LOCKED_MESSAGE, "error");
  let rows: { id?: number; name: string }[] = [];
  try {
    rows = JSON.parse(str(formData.get("courtsJson")) || "[]");
  } catch {
    done(path, "Couldn't read the courts list.", "error");
  }
  const clean = rows
    .map((r) => ({ id: Number(r.id) || undefined, name: String(r.name ?? "").trim().slice(0, 60) }))
    .filter((r) => r.name)
    .slice(0, 64);
  if (clean.length === 0) done(path, "You need at least one court.", "error");

  await db.transaction(async (tx) => {
    const existing = await tx.select().from(courts).where(eq(courts.tournamentId, t.id));
    const keep = new Set<number>();
    for (let i = 0; i < clean.length; i++) {
      const r = clean[i]!;
      const row = r.id ? existing.find((c) => c.id === r.id) : undefined;
      if (row) {
        keep.add(row.id);
        await tx.update(courts).set({ name: r.name, sortOrder: i }).where(eq(courts.id, row.id));
      } else {
        await tx.insert(courts).values({ tournamentId: t.id, name: r.name, sortOrder: i });
      }
    }
    const extra = existing.filter((c) => !keep.has(c.id)).map((c) => c.id);
    if (extra.length) {
      await tx.update(matches).set({ plannedCourtId: null, plannedQueueOrder: null }).where(inArray(matches.plannedCourtId, extra));
      await tx.delete(courts).where(inArray(courts.id, extra)); // matches on them become unassigned
    }
    await bump(tx, t.id);
  });
  done(path, `Saved ${clean.length} court${clean.length === 1 ? "" : "s"}.`);
}

// ---------- divisions ----------

export async function addDivision(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}`;
  if (t.settings.locked) done(path, LOCKED_MESSAGE, "error");
  try {
    const name = str(formData.get("name"));
    await db.transaction(async (tx) => {
      await createDivision(tx, t.id, {
        name,
        code: str(formData.get("code")),
        poolCount: clamp(intOr(formData.get("poolCount"), 0), 0, 64),
      });
      await bump(tx, t.id);
    });
    done(path, `Added ${name}. Add its teams on the Teams tab.`);
  } catch (e) {
    if (e instanceof ScheduleError) done(path, e.message, "error");
    throw e;
  }
}

export async function updateDivision(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}`;
  if (t.settings.locked) done(path, LOCKED_MESSAGE, "error");
  const id = intOr(formData.get("id"), 0);
  const name = str(formData.get("name"));
  if (!name) done(path, "Division name can't be empty.", "error");
  const courtIds = formData
    .getAll("courtIds")
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n > 0);
  await db.transaction(async (tx) => {
    await tx
      .update(divisions)
      .set({ name, code: str(formData.get("code")), courtIds })
      .where(and(eq(divisions.id, id), eq(divisions.tournamentId, t.id)));
    await bump(tx, t.id);
  });
  done(path, `Saved ${name}.`);
}

export async function removeDivision(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}`;
  if (t.settings.locked) done(path, LOCKED_MESSAGE, "error");
  try {
    const div = await db.transaction(async (tx) => {
      const d = await deleteDivision(tx, t.id, intOr(formData.get("id"), 0));
      await bump(tx, t.id);
      return d;
    });
    done(path, `Deleted ${div.name}.`);
  } catch (e) {
    if (e instanceof ScheduleError) done(path, e.message, "error");
    throw e;
  }
}

// ---------- teams ----------

export async function addTeam(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}/teams`;
  if (t.settings.locked) done(path, LOCKED_MESSAGE, "error");
  const name = str(formData.get("name"));
  if (!name) done(path, "Team name is required.", "error");
  const { div, stage } = await formDivision(formData, t.id, path);
  const poolId = intOr(formData.get("poolId"), 0);
  if (poolId && stage && (await poolScheduleExists(stage.id))) done(path, LOCKED_MSG, "error");
  if (poolId && stage) {
    const [p] = await db.select().from(pools).where(and(eq(pools.id, poolId), eq(pools.stageId, stage.id)));
    if (!p) done(path, "That pool isn't in this division.", "error");
  }
  const seed = intOr(formData.get("seed"), 0) || null;

  await db.transaction(async (tx) => {
    const [team] = await tx
      .insert(teams)
      .values({ tournamentId: t.id, divisionId: div.id, name, club: str(formData.get("club")), seed })
      .returning();
    if (poolId) {
      const [pos] = await tx.select({ m: max(poolTeams.position) }).from(poolTeams).where(eq(poolTeams.poolId, poolId));
      await tx.insert(poolTeams).values({ poolId, teamId: team!.id, position: (pos?.m ?? -1) + 1 });
    }
    await bump(tx, t.id);
  });
  done(path, `Added ${name}.`);
}

export async function updateTeam(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}/teams`;
  if (t.settings.locked) done(path, LOCKED_MESSAGE, "error");
  const id = intOr(formData.get("id"), 0);
  const name = str(formData.get("name"));
  if (!name) done(path, "Team name can't be empty.", "error");
  const [dupe] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.tournamentId, t.id), sql`lower(${teams.name}) = lower(${name})`, sql`${teams.id} <> ${id}`));
  if (dupe) done(path, `Another team is already named "${name}".`, "error");

  const [team] = await db.select().from(teams).where(and(eq(teams.id, id), eq(teams.tournamentId, t.id)));
  if (!team) done(path, "Team not found.", "error");
  const newDiv = intOr(formData.get("divisionId"), team.divisionId);
  const changingDivision = newDiv !== team.divisionId;
  if (changingDivision) {
    const [target] = await db.select().from(divisions).where(and(eq(divisions.id, newDiv), eq(divisions.tournamentId, t.id)));
    if (!target) done(path, "Division not found.", "error");
    const oldStage = await poolStageOf(db, t.id, team.divisionId);
    if (oldStage && (await poolScheduleExists(oldStage.id))) {
      done(path, "That team's division already has a pool schedule, so it can't change division.", "error");
    }
  }

  await db.transaction(async (tx) => {
    if (changingDivision) {
      // Leaving the old division's pools.
      const oldStage = await poolStageOf(tx, t.id, team.divisionId);
      if (oldStage) {
        const ids = (await tx.select({ id: pools.id }).from(pools).where(eq(pools.stageId, oldStage.id))).map((p) => p.id);
        if (ids.length) await tx.delete(poolTeams).where(and(eq(poolTeams.teamId, id), inArray(poolTeams.poolId, ids)));
      }
    }
    await tx
      .update(teams)
      .set({ name, club: str(formData.get("club")), seed: intOr(formData.get("seed"), 0) || null, divisionId: newDiv })
      .where(and(eq(teams.id, id), eq(teams.tournamentId, t.id)));
    await bump(tx, t.id);
  });
  done(path, changingDivision ? `Saved ${name} and moved it to another division (unassigned there).` : `Saved ${name}.`);
}

export async function deleteTeam(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}/teams`;
  if (t.settings.locked) done(path, LOCKED_MESSAGE, "error");
  const id = intOr(formData.get("id"), 0);
  const [team] = await db.select().from(teams).where(and(eq(teams.id, id), eq(teams.tournamentId, t.id)));
  if (!team) done(path, "Team not found.", "error");
  const stage = await poolStageOf(db, t.id, team.divisionId);
  if (stage && (await poolScheduleExists(stage.id))) done(path, LOCKED_MSG, "error");
  await db.transaction(async (tx) => {
    await tx.delete(teams).where(and(eq(teams.id, id), eq(teams.tournamentId, t.id)));
    await bump(tx, t.id);
  });
  done(path, "Team deleted.");
}

/** Match an imported pool label ("A", "pool a", "Pool A") to an existing pool. */
function findPool<T extends { name: string }>(list: T[], label: string): T | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/^pool\s*/, "").trim();
  return list.find((p) => norm(p.name) === norm(label));
}

export async function importTeams(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}/teams`;
  if (t.settings.locked) done(path, LOCKED_MESSAGE, "error");
  const mode = str(formData.get("mode")) === "replace" ? "replace" : "append";
  const { rows, errors } = parseTeamList(str(formData.get("csv")));
  if (rows.length === 0) done(path, "No teams found in the pasted text.", "error");

  const { div, stage } = await formDivision(formData, t.id, path);
  const allDivs = await db.select().from(divisions).where(eq(divisions.tournamentId, t.id));
  const multi = !!t.settings.multiDivision && allDivs.length > 1;
  // Each row goes to its own division when the paste has a division column; otherwise the chosen one.
  const divOfRow = (r: (typeof rows)[number]) => (multi ? (matchDivision(allDivs, r.division) ?? div) : div);
  const touched = [...new Set(rows.map((r) => divOfRow(r).id))];
  for (const d of touched) {
    const st = await poolStageOf(db, t.id, d);
    if (st && (await poolScheduleExists(st.id))) done(path, LOCKED_MSG, "error");
  }

  const warnings: string[] = errors.map((e) => `Line ${e.line}: ${e.message}`);
  for (const r of rows) {
    if (multi && r.division && !matchDivision(allDivs, r.division)) {
      warnings.push(`Line ${r.line}: no division "${r.division}"; added to ${div.name}.`);
    }
  }
  let added = 0;
  let skipped = 0;

  await db.transaction(async (tx) => {
    // "Replace" only replaces the chosen division's teams.
    if (mode === "replace") await tx.delete(teams).where(and(eq(teams.tournamentId, t.id), eq(teams.divisionId, div.id)));

    const existingNames = new Set(
      (await tx.select({ name: teams.name }).from(teams).where(eq(teams.tournamentId, t.id))).map((r) =>
        r.name.toLowerCase(),
      ),
    );
    const poolsByDiv = new Map<number, (typeof pools.$inferSelect)[]>();
    for (const d of touched) {
      const st = await poolStageOf(tx, t.id, d);
      poolsByDiv.set(d, st ? await tx.select().from(pools).where(eq(pools.stageId, st.id)).orderBy(asc(pools.sortOrder)) : []);
    }
    const poolList = poolsByDiv.get(div.id) ?? [];

    const fresh = rows.filter((r) => {
      if (existingNames.has(r.name.toLowerCase())) {
        skipped++;
        return false;
      }
      return true;
    });
    if (fresh.length === 0) return;

    const inserted = await tx
      .insert(teams)
      .values(fresh.map((r) => ({ tournamentId: t.id, divisionId: divOfRow(r).id, name: r.name, club: r.club, seed: r.seed })))
      .returning();
    added = inserted.length;

    const anyPoolColumn = fresh.some((r) => r.pool);
    if (anyPoolColumn) {
      const nextPos = new Map<number, number>();
      for (let i = 0; i < fresh.length; i++) {
        const label = fresh[i]!.pool;
        if (!label) continue;
        const pool = findPool(poolsByDiv.get(divOfRow(fresh[i]!).id) ?? [], label);
        if (!pool) {
          warnings.push(`Line ${fresh[i]!.line}: no pool named "${label}"; left unassigned.`);
          continue;
        }
        if (!nextPos.has(pool.id)) {
          const [pos] = await tx.select({ m: max(poolTeams.position) }).from(poolTeams).where(eq(poolTeams.poolId, pool.id));
          nextPos.set(pool.id, (pos?.m ?? -1) + 1);
        }
        const position = nextPos.get(pool.id)!;
        nextPos.set(pool.id, position + 1);
        await tx.insert(poolTeams).values({ poolId: pool.id, teamId: inserted[i]!.id, position });
      }
    } else if (mode === "replace" && poolList.length) {
      // Fresh roster with no pool column: snake the division's teams into its pools by seed.
      const ordered = orderBySeed(inserted.filter((x) => x.divisionId === div.id));
      const sizes = poolSizes(ordered.length, poolList.length);
      const links = snakeDistribute(ordered, sizes).flatMap((members, p) =>
        members.map((team, position) => ({ poolId: poolList[p]!.id, teamId: team.id, position })),
      );
      if (links.length) await tx.insert(poolTeams).values(links);
    }
    await bump(tx, t.id);
  });

  // Clubs that don't match the team name ("Auburn A" under "Anderson") are usually paste slips.
  const all = await db.select({ name: teams.name, club: teams.club }).from(teams).where(eq(teams.tournamentId, t.id));
  const freshNames = new Set(rows.map((r) => r.name.toLowerCase()));
  for (const [i, club] of clubMismatches(all)) {
    const x = all[i]!;
    if (freshNames.has(x.name.toLowerCase())) warnings.push(`${x.name} is listed under club "${x.club}" — similar teams are in "${club}".`);
  }
  const parts = [`Imported ${added} team${added === 1 ? "" : "s"}`];
  if (skipped) parts.push(`${skipped} already existed`);
  if (warnings.length) parts.push(warnings.slice(0, 5).join(" ") + (warnings.length > 5 ? " …" : ""));
  done(path, parts.map((x) => x.replace(/\.+$/, "")).join(". ") + ".", warnings.length ? "error" : "ok");
}

// ---------- pools ----------

export interface TeamEdit {
  id: number;
  name: string;
  club: string;
  seed: number | null;
  divisionId: number;
}

/**
 * Save the whole Teams tab at once: edits, new rows (negative ids) and deletions.
 * Nothing is written unless every change is valid.
 */
export async function saveTeamsAction(tid: number, rows: TeamEdit[], deleted: number[] = []): Promise<{ ok: boolean; message: string }> {
  await requireAdmin(tid);
  if (await isLocked(tid)) return { ok: false, message: LOCKED_MESSAGE };
  const names = new Map<string, string>();
  for (const r of rows) {
    const n = r.name.trim();
    if (!n) return { ok: false, message: "Every team needs a name." };
    const k = n.toLowerCase();
    if (names.has(k)) return { ok: false, message: `Two teams are named "${n}".` };
    names.set(k, n);
  }
  try {
    const changed = await db.transaction(async (tx) => {
      const existing = await tx.select().from(teams).where(eq(teams.tournamentId, tid));
      const byId = new Map(existing.map((t) => [t.id, t]));
      // Deletions first, so a deleted team's name can be reused.
      let removed = 0;
      for (const id of deleted) {
        const team = byId.get(id);
        if (!team) continue;
        const stage = await poolStageOf(tx, tid, team.divisionId);
        if (stage && (await poolScheduleExists(stage.id))) throw new ScheduleError(`${team.name} can't be deleted: ${LOCKED_MSG}`);
        await tx.delete(teams).where(and(eq(teams.id, id), eq(teams.tournamentId, tid)));
        byId.delete(id);
        removed++;
      }
      // Names must also be unique against teams not on this page (other divisions).
      const others = [...byId.values()].filter((t) => !rows.some((r) => r.id === t.id));
      for (const o of others) {
        if (names.has(o.name.toLowerCase())) throw new ScheduleError(`Another team is already named "${o.name}".`);
      }
      let n = 0;
      let added = 0;
      for (const r of rows) {
        if (r.id < 0) {
          const [target] = await tx.select().from(divisions).where(and(eq(divisions.id, r.divisionId), eq(divisions.tournamentId, tid)));
          if (!target) throw new ScheduleError("Division not found.");
          await tx.insert(teams).values({ tournamentId: tid, divisionId: target.id, name: r.name.trim(), club: r.club.trim(), seed: r.seed && r.seed > 0 ? Math.floor(r.seed) : null });
          added++;
          continue;
        }
        const team = byId.get(r.id);
        if (!team) continue;
        const name = r.name.trim();
        const club = r.club.trim();
        const seed = r.seed && r.seed > 0 ? Math.floor(r.seed) : null;
        const divisionId = r.divisionId || team.divisionId;
        if (team.name === name && team.club === club && team.seed === seed && team.divisionId === divisionId) continue;
        if (divisionId !== team.divisionId) {
          const [target] = await tx.select().from(divisions).where(and(eq(divisions.id, divisionId), eq(divisions.tournamentId, tid)));
          if (!target) throw new ScheduleError("Division not found.");
          const oldStage = await poolStageOf(tx, tid, team.divisionId);
          if (oldStage) {
            const [m] = await tx.select({ n: sql<number>`count(*)::int` }).from(matches).where(eq(matches.stageId, oldStage.id));
            if ((m?.n ?? 0) > 0) throw new ScheduleError(`${name}'s division already has a pool schedule, so it can't change division.`);
            const ids = (await tx.select({ id: pools.id }).from(pools).where(eq(pools.stageId, oldStage.id))).map((p) => p.id);
            if (ids.length) await tx.delete(poolTeams).where(and(eq(poolTeams.teamId, team.id), inArray(poolTeams.poolId, ids)));
          }
        }
        await tx.update(teams).set({ name, club, seed, divisionId }).where(eq(teams.id, team.id));
        n++;
      }
      if (n || added || removed) await bump(tx, tid);
      return [n && `updated ${n}`, added && `added ${added}`, removed && `deleted ${removed}`].filter(Boolean).join(", ");
    });
    revalidatePath(`/admin/t/${tid}`, "layout");
    return { ok: true, message: changed ? `Saved: ${changed}.` : "Nothing to save." };
  } catch (e) {
    if (e instanceof ScheduleError) return { ok: false, message: e.message };
    throw e;
  }
}

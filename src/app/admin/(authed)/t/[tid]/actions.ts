"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray, max, sql } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { courts, divisions, matches, pools, poolTeams, stages, teams, tournaments } from "@/db/schema";
import { bump } from "@/db/mutate";
import { requireAdmin } from "@/lib/session";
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
  await requireAdmin();
  const tid = intOr(formData.get("tid"), 0);
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, tid));
  if (!t) redirect(withFlash("/admin", "Tournament not found.", "error"));
  return t;
}

async function poolStageOf(tx: Tx | typeof db, tid: number) {
  const [row] = await tx
    .select({ stage: stages })
    .from(stages)
    .innerJoin(divisions, eq(divisions.id, stages.divisionId))
    .where(and(eq(divisions.tournamentId, tid), eq(stages.type, "pool")))
    .orderBy(asc(stages.sortOrder))
    .limit(1);
  return row?.stage ?? null;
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
  const name = str(formData.get("name"));
  const startDate = str(formData.get("startDate"));
  if (!name || !startDate) done(path, "Name and start date are required.", "error");
  const slug = slugify(str(formData.get("slug")) || name);
  const [clash] = await db
    .select({ id: tournaments.id })
    .from(tournaments)
    .where(and(eq(tournaments.slug, slug), sql`${tournaments.id} <> ${t.id}`));
  if (clash) done(path, `The link name "${slug}" is used by another tournament.`, "error");

  await db.transaction(async (tx) => {
    await tx
      .update(tournaments)
      .set({
        name,
        slug,
        venue: str(formData.get("venue")),
        startDate,
        endDate: str(formData.get("endDate")) || startDate,
        settings: {
          ...t.settings,
          format: (str(formData.get("format")) as TournamentFormat) || t.settings.format,
          advanceBestThirds: formData.get("advanceBestThirds") === "on",
          defaultMatchMinutes: clamp(intOr(formData.get("defaultMatchMinutes"), 50), 10, 240),
          staleAfterMinutes: clamp(intOr(formData.get("staleAfterMinutes"), 3), 1, 60),
        },
      })
      .where(eq(tournaments.id, t.id));
    await bump(tx, t.id);
  });
  done(path, "Settings saved.");
}

export async function updatePoolStage(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}`;
  const stage = await poolStageOf(db, t.id);
  if (!stage) done(path, "No pool stage found.", "error");

  const mode = str(formData.get("mode")) === "best_of" ? "best_of" : "fixed_sets";
  const sets = clamp(intOr(formData.get("sets"), mode === "best_of" ? 3 : 2), 1, 7);
  const targets = str(formData.get("targets"))
    .split(/[,\s]+/)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0 && n <= 99);
  if (targets.length === 0) done(path, "Enter at least one set target, e.g. 25,25,15.", "error");
  if (mode === "best_of" && sets % 2 === 0) done(path, "Best-of needs an odd number of sets.", "error");
  const matchFormat: MatchFormat = { mode, sets, targets, winBy: clamp(intOr(formData.get("winBy"), 2), 1, 5) };

  const validKeys = Object.keys(TIEBREAKER_LABELS) as TiebreakerKey[];
  const tiebreakers = str(formData.get("tiebreakers"))
    .split(",")
    .filter((k): k is TiebreakerKey => validKeys.includes(k as TiebreakerKey));
  if (tiebreakers.length === 0) done(path, "Choose at least one tiebreaker.", "error");

  const roundRobin = str(formData.get("roundRobin")) === "partial" ? "partial" : "full";
  const config: PoolStageConfig = {
    roundRobin,
    ...(roundRobin === "partial" ? { matchesPerTeam: clamp(intOr(formData.get("matchesPerTeam"), 3), 1, 20) } : {}),
    tiebreakers: [...new Set(tiebreakers)],
  };

  await db.transaction(async (tx) => {
    await tx.update(stages).set({ matchFormat, config }).where(eq(stages.id, stage.id));
    await bump(tx, t.id);
  });
  done(path, "Pool play format saved.");
}

export async function updateCourts(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}`;
  const names = str(formData.get("courts"))
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 64);
  if (names.length === 0) done(path, "You need at least one court.", "error");

  await db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(courts)
      .where(eq(courts.tournamentId, t.id))
      .orderBy(asc(courts.sortOrder), asc(courts.id));
    for (let i = 0; i < names.length; i++) {
      const row = existing[i];
      if (row) await tx.update(courts).set({ name: names[i]!, sortOrder: i }).where(eq(courts.id, row.id));
      else await tx.insert(courts).values({ tournamentId: t.id, name: names[i]!, sortOrder: i });
    }
    const extra = existing.slice(names.length).map((c) => c.id);
    if (extra.length) {
      await tx.update(matches).set({ plannedCourtId: null, plannedQueueOrder: null }).where(inArray(matches.plannedCourtId, extra));
      await tx.delete(courts).where(inArray(courts.id, extra)); // matches on them become unassigned
    }
    await bump(tx, t.id);
  });
  done(path, `Saved ${names.length} court${names.length === 1 ? "" : "s"}.`);
}

// ---------- teams ----------

export async function addTeam(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}/teams`;
  const name = str(formData.get("name"));
  if (!name) done(path, "Team name is required.", "error");
  const poolId = intOr(formData.get("poolId"), 0);
  const stage = await poolStageOf(db, t.id);
  if (poolId && stage && (await poolScheduleExists(stage.id))) done(path, LOCKED_MSG, "error");

  const [div] = await db.select().from(divisions).where(eq(divisions.tournamentId, t.id)).limit(1);
  if (!div) done(path, "Tournament has no division.", "error");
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
  const id = intOr(formData.get("id"), 0);
  const name = str(formData.get("name"));
  if (!name) done(path, "Team name can't be empty.", "error");
  const [dupe] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.tournamentId, t.id), sql`lower(${teams.name}) = lower(${name})`, sql`${teams.id} <> ${id}`));
  if (dupe) done(path, `Another team is already named "${name}".`, "error");

  await db.transaction(async (tx) => {
    await tx
      .update(teams)
      .set({ name, club: str(formData.get("club")), seed: intOr(formData.get("seed"), 0) || null })
      .where(and(eq(teams.id, id), eq(teams.tournamentId, t.id)));
    await bump(tx, t.id);
  });
  done(path, `Saved ${name}.`);
}

export async function deleteTeam(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}/teams`;
  const id = intOr(formData.get("id"), 0);
  const stage = await poolStageOf(db, t.id);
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
  const mode = str(formData.get("mode")) === "replace" ? "replace" : "append";
  const { rows, errors } = parseTeamList(str(formData.get("csv")));
  if (rows.length === 0) done(path, "No teams found in the pasted text.", "error");

  const stage = await poolStageOf(db, t.id);
  if (stage && (await poolScheduleExists(stage.id))) done(path, LOCKED_MSG, "error");
  const [div] = await db.select().from(divisions).where(eq(divisions.tournamentId, t.id)).limit(1);
  if (!div) done(path, "Tournament has no division.", "error");

  const warnings: string[] = errors.map((e) => `Line ${e.line}: ${e.message}`);
  let added = 0;
  let skipped = 0;

  await db.transaction(async (tx) => {
    if (mode === "replace") await tx.delete(teams).where(eq(teams.tournamentId, t.id));

    const existingNames = new Set(
      (await tx.select({ name: teams.name }).from(teams).where(eq(teams.tournamentId, t.id))).map((r) =>
        r.name.toLowerCase(),
      ),
    );
    const poolList = stage
      ? await tx.select().from(pools).where(eq(pools.stageId, stage.id)).orderBy(asc(pools.sortOrder))
      : [];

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
      .values(fresh.map((r) => ({ tournamentId: t.id, divisionId: div.id, name: r.name, club: r.club, seed: r.seed })))
      .returning();
    added = inserted.length;

    const anyPoolColumn = fresh.some((r) => r.pool);
    if (anyPoolColumn) {
      const nextPos = new Map<number, number>();
      for (let i = 0; i < fresh.length; i++) {
        const label = fresh[i]!.pool;
        if (!label) continue;
        const pool = findPool(poolList, label);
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
      // Fresh roster with no pool column: snake everyone into the existing pools by seed.
      const ordered = orderBySeed(inserted);
      const sizes = poolSizes(ordered.length, poolList.length);
      const links = snakeDistribute(ordered, sizes).flatMap((members, p) =>
        members.map((team, position) => ({ poolId: poolList[p]!.id, teamId: team.id, position })),
      );
      if (links.length) await tx.insert(poolTeams).values(links);
    }
    await bump(tx, t.id);
  });

  const parts = [`Imported ${added} team${added === 1 ? "" : "s"}`];
  if (skipped) parts.push(`${skipped} already existed`);
  if (warnings.length) parts.push(warnings.slice(0, 5).join(" ") + (warnings.length > 5 ? " …" : ""));
  done(path, parts.map((x) => x.replace(/\.+$/, "")).join(". ") + ".", warnings.length ? "error" : "ok");
}

// ---------- pools ----------

export async function addPool(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}/pools`;
  const stage = await poolStageOf(db, t.id);
  if (!stage) done(path, "No pool stage found.", "error");
  const existing = await db.select().from(pools).where(eq(pools.stageId, stage.id));
  const name = str(formData.get("name")) || `Pool ${poolName(existing.length)}`;
  await db.transaction(async (tx) => {
    await tx.insert(pools).values({ stageId: stage.id, name, sortOrder: existing.length });
    await bump(tx, t.id);
  });
  done(path, `Added ${name}.`);
}

export async function renamePool(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}/pools`;
  const name = str(formData.get("name"));
  if (!name) done(path, "Pool name can't be empty.", "error");
  await db.transaction(async (tx) => {
    await tx.update(pools).set({ name }).where(eq(pools.id, intOr(formData.get("poolId"), 0)));
    await bump(tx, t.id);
  });
  done(path, `Renamed to ${name}.`);
}

export async function deletePool(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}/pools`;
  const poolId = intOr(formData.get("poolId"), 0);
  const [members] = await db.select({ n: sql<number>`count(*)::int` }).from(poolTeams).where(eq(poolTeams.poolId, poolId));
  if ((members?.n ?? 0) > 0) done(path, "Move the teams out of this pool before deleting it.", "error");
  await db.transaction(async (tx) => {
    await tx.delete(pools).where(eq(pools.id, poolId));
    await bump(tx, t.id);
  });
  done(path, "Pool deleted.");
}

export async function moveTeam(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}/pools`;
  const teamId = intOr(formData.get("teamId"), 0);
  const toPoolId = intOr(formData.get("toPoolId"), 0); // 0 = unassigned
  const stage = await poolStageOf(db, t.id);
  if (!stage) done(path, "No pool stage found.", "error");
  if (await poolScheduleExists(stage.id)) done(path, LOCKED_MSG, "error");

  await db.transaction(async (tx) => {
    const stagePoolIds = (await tx.select({ id: pools.id }).from(pools).where(eq(pools.stageId, stage.id))).map((p) => p.id);
    if (stagePoolIds.length) {
      await tx.delete(poolTeams).where(and(eq(poolTeams.teamId, teamId), inArray(poolTeams.poolId, stagePoolIds)));
    }
    if (toPoolId && stagePoolIds.includes(toPoolId)) {
      const [pos] = await tx.select({ m: max(poolTeams.position) }).from(poolTeams).where(eq(poolTeams.poolId, toPoolId));
      await tx.insert(poolTeams).values({ poolId: toPoolId, teamId, position: (pos?.m ?? -1) + 1 });
    }
    await bump(tx, t.id);
  });
  done(path, "Team moved.");
}

export async function redistributeTeams(formData: FormData) {
  const t = await ctx(formData);
  const path = `/admin/t/${t.id}/pools`;
  const stage = await poolStageOf(db, t.id);
  if (!stage) done(path, "No pool stage found.", "error");
  if (await poolScheduleExists(stage.id)) done(path, LOCKED_MSG, "error");

  await db.transaction(async (tx) => {
    const poolList = await tx.select().from(pools).where(eq(pools.stageId, stage.id)).orderBy(asc(pools.sortOrder), asc(pools.id));
    if (poolList.length === 0) return;
    const roster = await tx.select().from(teams).where(eq(teams.tournamentId, t.id)).orderBy(asc(teams.id));
    await tx.delete(poolTeams).where(inArray(poolTeams.poolId, poolList.map((p) => p.id)));
    const sizes = poolSizes(roster.length, poolList.length);
    const links = snakeDistribute(orderBySeed(roster), sizes).flatMap((members, p) =>
      members.map((team, position) => ({ poolId: poolList[p]!.id, teamId: team.id, position })),
    );
    if (links.length) await tx.insert(poolTeams).values(links);
    await bump(tx, t.id);
  });
  done(path, "Teams re-distributed by seed (snake).");
}

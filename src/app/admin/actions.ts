"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { courts, divisions, pools, poolTeams, stages, teams, tournaments } from "@/db/schema";
import { bump } from "@/db/mutate";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, passwordMatches, signSession } from "@/lib/auth";
import { requireAdmin } from "@/lib/session";
import { clamp, intOr, slugify, str, withFlash } from "@/lib/util";
import { parseTeamList } from "@/engine/csv";
import { orderBySeed, poolName, poolSizes, snakeDistribute } from "@/engine/pools";
import {
  DEFAULT_BEST_OF_3,
  DEFAULT_POOL_FORMAT,
  DEFAULT_SETTINGS,
  defaultTiebreakers,
  type PoolStageConfig,
  type TournamentFormat,
} from "@/engine/types";

export async function login(formData: FormData) {
  const name = str(formData.get("name")).slice(0, 40);
  const password = str(formData.get("password"));
  const next = str(formData.get("next"));
  const safeNext = next.startsWith("/admin") ? next : "/admin";

  if (!name) redirect(withFlash(`/admin/login?next=${encodeURIComponent(safeNext)}`, "Enter your name.", "error"));
  if (!(await passwordMatches(password))) {
    await new Promise((r) => setTimeout(r, 600)); // slow down guessing
    redirect(withFlash(`/admin/login?next=${encodeURIComponent(safeNext)}`, "Wrong password.", "error"));
  }
  const jar = await cookies();
  jar.set(SESSION_COOKIE, await signSession(name), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  redirect(safeNext);
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/admin/login");
}

export async function createTournament(formData: FormData) {
  await requireAdmin();
  const name = str(formData.get("name"));
  const venue = str(formData.get("venue"));
  const startDate = str(formData.get("startDate"));
  const endDate = str(formData.get("endDate")) || startDate;
  const teamCount = clamp(intOr(formData.get("teamCount"), 0), 2, 256);
  const poolCount = clamp(intOr(formData.get("poolCount"), 1), 1, 64);
  const courtCount = clamp(intOr(formData.get("courtCount"), 1), 1, 64);
  const format = (str(formData.get("format")) as TournamentFormat) || "pool_bracket";
  const poolFormat = str(formData.get("poolFormat")) === "bo3" ? DEFAULT_BEST_OF_3 : DEFAULT_POOL_FORMAT;
  const roundRobin = str(formData.get("roundRobin")) === "partial" ? "partial" : "full";
  const matchesPerTeam = clamp(intOr(formData.get("matchesPerTeam"), 3), 1, 20);
  const pasted = parseTeamList(str(formData.get("teams")));

  if (!name || !startDate) redirect(withFlash("/admin/new", "Name and start date are required.", "error"));
  if (poolCount > teamCount) redirect(withFlash("/admin/new", "More pools than teams.", "error"));

  // Pasted names first (in seed order), then placeholders up to the expected team count.
  const named = orderBySeed(pasted.rows);
  const teamSpecs = Array.from({ length: Math.max(teamCount, named.length) }, (_, i) => {
    const row = named[i];
    return row
      ? { name: row.name, club: row.club, seed: row.seed ?? i + 1 }
      : { name: `Team ${i + 1}`, club: "", seed: i + 1 };
  });

  let slug = slugify(`${name}-${startDate.slice(0, 4)}`);
  const clash = await db.select({ id: tournaments.id }).from(tournaments).where(eq(tournaments.slug, slug));
  if (clash.length) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;

  const tid = await db.transaction(async (tx) => {
    const [t] = await tx
      .insert(tournaments)
      .values({
        slug,
        name,
        venue,
        startDate,
        endDate,
        settings: { ...DEFAULT_SETTINGS, format },
      })
      .returning();
    const [div] = await tx.insert(divisions).values({ tournamentId: t!.id, name: "Open" }).returning();
    await tx.insert(courts).values(
      Array.from({ length: courtCount }, (_, i) => ({ tournamentId: t!.id, name: `Court ${i + 1}`, sortOrder: i })),
    );
    const config: PoolStageConfig = {
      roundRobin,
      ...(roundRobin === "partial" ? { matchesPerTeam } : {}),
      tiebreakers: defaultTiebreakers(poolFormat),
    };
    const [stage] = await tx
      .insert(stages)
      .values({ divisionId: div!.id, type: "pool", name: "Pool Play", sortOrder: 0, matchFormat: poolFormat, config })
      .returning();
    const teamRows = await tx
      .insert(teams)
      .values(teamSpecs.map((s) => ({ ...s, tournamentId: t!.id, divisionId: div!.id })))
      .returning();
    const sizes = poolSizes(teamRows.length, poolCount);
    const poolRows = await tx
      .insert(pools)
      .values(sizes.map((_, i) => ({ stageId: stage!.id, name: `Pool ${poolName(i)}`, sortOrder: i })))
      .returning();
    const distributed = snakeDistribute(teamRows, sizes);
    const links = distributed.flatMap((members, p) =>
      members.map((team, position) => ({ poolId: poolRows[p]!.id, teamId: team.id, position })),
    );
    if (links.length) await tx.insert(poolTeams).values(links);
    await bump(tx, t!.id);
    return t!.id;
  });

  const note = pasted.errors.length ? ` (${pasted.errors.length} pasted rows skipped)` : "";
  redirect(withFlash(`/admin/t/${tid}/teams`, `Tournament created${note}. Review teams and pools next.`));
}

export async function setActiveTournament(formData: FormData) {
  await requireAdmin();
  const id = intOr(formData.get("id"), 0);
  await db.transaction(async (tx) => {
    await tx.update(tournaments).set({ isActive: false }).where(eq(tournaments.isActive, true));
    await tx.update(tournaments).set({ isActive: true }).where(eq(tournaments.id, id));
    await bump(tx, id);
  });
  redirect(withFlash("/admin", "Active tournament updated."));
}

export async function deleteTournament(formData: FormData) {
  await requireAdmin();
  const id = intOr(formData.get("id"), 0);
  const typed = str(formData.get("confirmName"));
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, id));
  if (!t) redirect("/admin");
  if (typed !== t.name) {
    redirect(withFlash(`/admin/t/${id}`, "Type the tournament name exactly to delete it.", "error"));
  }
  await db.delete(tournaments).where(eq(tournaments.id, id));
  redirect(withFlash("/admin", `Deleted "${t.name}".`));
}

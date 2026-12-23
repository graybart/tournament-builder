"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { accounts, courts, poolTeams, teams, tournaments } from "@/db/schema";
import { createDivision, matchDivision } from "@/db/divisions";
import { bump } from "@/db/mutate";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, setupPasswordMatches, signSession } from "@/lib/auth";
import { requireAdmin, requireSiteAdmin } from "@/lib/session";
import { accountByUsername, accountCount, normalizeUsername, usernameProblem } from "@/db/accounts";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/password";
import { divisionCookie } from "@/lib/division";
import { clamp, intOr, rawStr, slugify, str, withFlash } from "@/lib/util";
import { parseTeamList } from "@/engine/csv";
import { orderBySeed, poolSizes, snakeDistribute } from "@/engine/pools";
import { DEFAULT_BEST_OF_3, DEFAULT_POOL_FORMAT, DEFAULT_SETTINGS, type TournamentFormat } from "@/engine/types";

const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: SESSION_TTL_SECONDS };

const safeNextOf = (next: string) => (next.startsWith("/admin") || next.startsWith("/report") ? next : "/admin");

export async function login(formData: FormData) {
  const username = normalizeUsername(str(formData.get("username")));
  const password = rawStr(formData.get("password"));
  const safeNext = safeNextOf(str(formData.get("next")));
  const back = `/admin/login?next=${encodeURIComponent(safeNext)}`;

  if (!username || !password) redirect(withFlash(back, "Enter your username and password.", "error"));
  const account = await accountByUsername(username);
  // verifyPassword takes the same time whether or not the account exists.
  const ok = await verifyPassword(password, account?.passwordHash);
  if (!account || !ok || account.disabled) {
    await new Promise((r) => setTimeout(r, 400)); // slow down guessing
    redirect(withFlash(back, account?.disabled && ok ? "This account is turned off. Ask an admin." : "Wrong username or password.", "error"));
  }
  await db.update(accounts).set({ lastLoginAt: new Date() }).where(eq(accounts.id, account.id));
  (await cookies()).set(SESSION_COOKIE, await signSession(account), cookieOptions);
  // Scorers go to their tournament's report page; hub accounts to its hub page.
  if (account.role === "scorer" || account.role === "hub") {
    const [t] = account.tournamentId ? await db.select({ slug: tournaments.slug }).from(tournaments).where(eq(tournaments.id, account.tournamentId)) : [];
    redirect(t ? `/report/${t.slug}${account.role === "hub" ? "/hub" : ""}` : "/report");
  }
  redirect(safeNext);
}

/**
 * First run: a site with no accounts yet. The old shared ADMIN_PASSWORD proves you may create the
 * first owner account; after that it isn't used for anything.
 */
export async function setupOwner(formData: FormData) {
  const back = "/admin/login";
  if ((await accountCount()) > 0) redirect(withFlash(back, "Setup is already done. Sign in with your account.", "error"));
  if (!(await setupPasswordMatches(rawStr(formData.get("setupPassword"))))) {
    await new Promise((r) => setTimeout(r, 600));
    redirect(withFlash(back, "That isn’t the setup password (ADMIN_PASSWORD).", "error"));
  }
  const username = normalizeUsername(str(formData.get("username")));
  const name = str(formData.get("name")).slice(0, 60) || username;
  const password = rawStr(formData.get("password"));
  const problem = usernameProblem(username) ?? passwordProblem(password) ?? (password !== rawStr(formData.get("password2")) ? "The passwords don’t match." : null);
  if (problem) redirect(withFlash(back, problem, "error"));
  const [account] = await db.insert(accounts).values({ username, name, passwordHash: await hashPassword(password), role: "owner", lastLoginAt: new Date() }).returning();
  (await cookies()).set(SESSION_COOKIE, await signSession(account!), cookieOptions);
  redirect(withFlash("/admin", `Welcome, ${name}. You’re the owner: add other admins under Accounts.`));
}

/** Remember which division the organizer is working on (per tournament, this browser). */
export async function chooseDivision(formData: FormData) {
  const tid = intOr(formData.get("tid"), 0);
  await requireAdmin(tid);
  const div = intOr(formData.get("div"), 0);
  const back = str(formData.get("back"));
  (await cookies()).set(divisionCookie(tid), String(div), { httpOnly: true, sameSite: "lax", path: "/admin", maxAge: 60 * 60 * 24 * 30 });
  redirect(back.startsWith(`/admin/t/${tid}`) ? back : `/admin/t/${tid}`);
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/admin/login");
}

interface WizardDivision {
  name: string;
  code: string;
  teams: number;
  pools: number;
}

/** Division rows from the wizard (several divisions), or one "Open" division from the Size fields. */
function wizardDivisions(formData: FormData): WizardDivision[] {
  if (formData.get("multiDivision") !== "on") {
    return [{ name: "Open", code: "", teams: clamp(intOr(formData.get("teamCount"), 0), 2, 256), pools: clamp(intOr(formData.get("poolCount"), 1), 1, 64) }];
  }
  let raw: unknown;
  try {
    raw = JSON.parse(str(formData.get("divisionsJson")) || "[]");
  } catch {
    raw = [];
  }
  return (Array.isArray(raw) ? raw : [])
    .map((d: Record<string, unknown>) => ({
      name: String(d.name ?? "").trim().slice(0, 60),
      code: String(d.code ?? "").trim().slice(0, 12),
      teams: clamp(Math.trunc(Number(d.teams) || 0), 0, 256),
      pools: clamp(Math.trunc(Number(d.pools) || 1), 1, 64),
    }))
    .filter((d) => d.name);
}

export async function createTournament(formData: FormData) {
  await requireSiteAdmin();
  const name = str(formData.get("name"));
  const venue = str(formData.get("venue"));
  const startDate = str(formData.get("startDate"));
  const endDate = str(formData.get("endDate")) || startDate;
  const courtCount = clamp(intOr(formData.get("courtCount"), 1), 1, 64);
  const format = (str(formData.get("format")) as TournamentFormat) || "pool_bracket";
  const poolFormat = str(formData.get("poolFormat")) === "bo3" ? DEFAULT_BEST_OF_3 : DEFAULT_POOL_FORMAT;
  const roundRobin = str(formData.get("roundRobin")) === "partial" ? "partial" : "full";
  const matchesPerTeam = clamp(intOr(formData.get("matchesPerTeam"), 3), 1, 20);
  const pasted = parseTeamList(str(formData.get("teams")));
  const multi = formData.get("multiDivision") === "on";
  const divs = wizardDivisions(formData);

  if (!name || !startDate) redirect(withFlash("/admin/new", "Name and start date are required.", "error"));
  if (!divs.length) redirect(withFlash("/admin/new", "Add at least one division.", "error"));

  // Pasted teams go to the division named in their row (multi), else the first division.
  const pastedFor = new Map<number, typeof pasted.rows>();
  let unmatched = 0;
  for (const row of pasted.rows) {
    let i = 0;
    if (multi && row.division) {
      const hit = matchDivision(divs, row.division);
      if (hit) i = divs.indexOf(hit);
      else unmatched++;
    }
    pastedFor.set(i, [...(pastedFor.get(i) ?? []), row]);
  }
  const specs = divs.map((d, i) => {
    // Pasted names first (in seed order), then placeholders up to the expected team count.
    const named = orderBySeed(pastedFor.get(i) ?? []);
    const count = Math.max(d.teams, named.length);
    const prefix = multi ? `${d.code || d.name} ` : "";
    const list = Array.from({ length: count }, (_, k) => {
      const row = named[k];
      return row ? { name: row.name, club: row.club, seed: row.seed ?? k + 1 } : { name: `${prefix}Team ${k + 1}`, club: "", seed: k + 1 };
    });
    return { ...d, list };
  });
  for (const d of specs) {
    if (d.list.length < 2) redirect(withFlash("/admin/new", `${d.name} needs at least 2 teams.`, "error"));
    if (d.pools > d.list.length) redirect(withFlash("/admin/new", `${d.name} has more pools than teams.`, "error"));
  }

  let slug = slugify(`${name}-${startDate.slice(0, 4)}`);
  const clash = await db.select({ id: tournaments.id }).from(tournaments).where(eq(tournaments.slug, slug));
  if (clash.length) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;

  const tid = await db.transaction(async (tx) => {
    const [t] = await tx
      .insert(tournaments)
      .values({ slug, name, venue, startDate, endDate, settings: { ...DEFAULT_SETTINGS, format, multiDivision: multi } })
      .returning();
    await tx.insert(courts).values(
      Array.from({ length: courtCount }, (_, i) => ({ tournamentId: t!.id, name: `Court ${i + 1}`, sortOrder: i })),
    );
    for (const d of specs) {
      const created = await createDivision(tx, t!.id, {
        name: d.name,
        code: d.code,
        poolCount: d.pools,
        format: poolFormat,
        roundRobin,
        matchesPerTeam,
      });
      const teamRows = await tx
        .insert(teams)
        .values(d.list.map((s) => ({ ...s, tournamentId: t!.id, divisionId: created.division.id })))
        .returning();
      const sizes = poolSizes(teamRows.length, d.pools);
      const links = snakeDistribute(teamRows, sizes).flatMap((members, p) =>
        members.map((team, position) => ({ poolId: created.pools[p]!.id, teamId: team.id, position })),
      );
      if (links.length) await tx.insert(poolTeams).values(links);
    }
    await bump(tx, t!.id);
    return t!.id;
  });

  const notes = [
    pasted.errors.length ? `${pasted.errors.length} pasted rows skipped` : "",
    unmatched ? `${unmatched} pasted teams had an unknown division and went to ${divs[0]!.name}` : "",
  ].filter(Boolean);
  redirect(withFlash(`/admin/t/${tid}/teams`, `Tournament created${notes.length ? ` (${notes.join("; ")})` : ""}. Review teams and pools next.`));
}

/** Put a tournament on the public home page (several can be live at once) or take it off. */
export async function setActiveTournament(formData: FormData) {
  const id = intOr(formData.get("id"), 0);
  await requireAdmin(id);
  const live = formData.get("live") !== "0";
  const [t] = await db.select({ name: tournaments.name }).from(tournaments).where(eq(tournaments.id, id));
  if (!t) redirect("/admin");
  await db.transaction(async (tx) => {
    await tx.update(tournaments).set({ isActive: live }).where(eq(tournaments.id, id));
    await bump(tx, id);
  });
  const back = str(formData.get("back"));
  redirect(withFlash(back.startsWith("/admin") ? back : "/admin", live ? `“${t.name}” is live.` : `“${t.name}” is no longer live.`));
}

export async function deleteTournament(formData: FormData) {
  await requireSiteAdmin();
  const id = intOr(formData.get("id"), 0);
  const typed = str(formData.get("confirmName"));
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, id));
  if (t?.settings.locked) redirect(withFlash(`/admin/t/${id}`, "This tournament is locked for event day. Unlock it in Settings → Event-day lock before deleting it.", "error"));
  if (!t) redirect("/admin");
  if (typed !== t.name) {
    redirect(withFlash(`/admin/t/${id}`, "Type the tournament name exactly to delete it.", "error"));
  }
  await db.delete(tournaments).where(eq(tournaments.id, id));
  redirect(withFlash("/admin", `Deleted "${t.name}".`));
}

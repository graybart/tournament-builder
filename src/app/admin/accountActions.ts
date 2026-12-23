"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { accountTournaments, accounts, tournaments } from "@/db/schema";
import { accountById, isMemberRole, isSiteAdmin, normalizeUsername, usernameProblem, usernameTaken, type Account, type Role } from "@/db/accounts";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signSession } from "@/lib/auth";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/password";
import { currentAccount, requireAdmin, requireSiteAdmin, type AdminSession } from "@/lib/session";
import { intOr, rawStr, str, withFlash } from "@/lib/util";

const ACCOUNTS = "/admin/accounts";
const fail = (path: string, msg: string): never => redirect(withFlash(path, msg, "error"));

/** May `me` create or change an account with this role? Owners: any. Site admins: tournament admins only. */
function mayManage(me: Account, role: Role) {
  if (me.role === "owner") return true;
  return me.role === "admin" && role === "event_admin";
}

async function ownerCount(exceptId?: number) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(accounts)
    .where(and(eq(accounts.role, "owner"), eq(accounts.disabled, false), exceptId ? ne(accounts.id, exceptId) : undefined));
  return r?.n ?? 0;
}

/** Tournament ids from checkboxes, limited to ones that exist. */
async function tournamentIds(formData: FormData) {
  const ids = formData.getAll("tournaments").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return [];
  const rows = await db.select({ id: tournaments.id }).from(tournaments).where(inArray(tournaments.id, ids));
  return rows.map((r) => r.id);
}

/** New username, name and password from a form, or a redirect with what's wrong. */
async function newCredentials(formData: FormData, back: string) {
  const username = normalizeUsername(str(formData.get("username")));
  const name = str(formData.get("name")).slice(0, 60) || username;
  const password = rawStr(formData.get("password"));
  const problem = usernameProblem(username) ?? passwordProblem(password);
  if (problem) fail(back, problem);
  if (await usernameTaken(username)) fail(back, `The username “${username}” is taken.`);
  return { username, name, passwordHash: await hashPassword(password) };
}

// ---------- site accounts (Accounts page) ----------

export async function createAccount(formData: FormData) {
  const me = await requireSiteAdmin();
  const role = str(formData.get("role")) as Role;
  if (!["owner", "admin", "event_admin"].includes(role) || !mayManage(me.account, role)) fail(ACCOUNTS, "You can’t create that kind of account.");
  const creds = await newCredentials(formData, ACCOUNTS);
  const tids = role === "event_admin" ? await tournamentIds(formData) : [];
  await db.transaction(async (tx) => {
    const [a] = await tx.insert(accounts).values({ ...creds, role }).returning({ id: accounts.id });
    if (tids.length) await tx.insert(accountTournaments).values(tids.map((t) => ({ accountId: a!.id, tournamentId: t })));
  });
  revalidatePath(ACCOUNTS);
  redirect(withFlash(ACCOUNTS, `Added ${creds.name} (${creds.username}). Give them their username and password.`));
}

/** Load an account `me` may change, or redirect. */
async function manageable(me: AdminSession, id: number, back: string) {
  const a = await accountById(id);
  if (!a || a.role === "scorer" || a.role === "hub") fail(back, "Account not found.");
  if (!mayManage(me.account, a!.role)) fail(back, "You can’t change that account.");
  return a!;
}

export async function updateAccount(formData: FormData) {
  const me = await requireSiteAdmin();
  const a = await manageable(me, intOr(formData.get("id"), 0), ACCOUNTS);
  const name = str(formData.get("name")).slice(0, 60) || a.name;
  const role = (str(formData.get("role")) || a.role) as Role;
  const disabled = formData.get("disabled") === "on";
  if (!["owner", "admin", "event_admin"].includes(role) || !mayManage(me.account, role)) fail(ACCOUNTS, "You can’t give that role.");
  if (a.id === me.account.id && (disabled || role !== a.role)) fail(ACCOUNTS, "You can’t change your own role or turn off your own account.");
  if (a.role === "owner" && (role !== "owner" || disabled) && (await ownerCount(a.id)) === 0) fail(ACCOUNTS, "Keep at least one active owner.");
  const tids = role === "event_admin" ? await tournamentIds(formData) : [];
  const signOut = role !== a.role || (disabled && !a.disabled);
  await db.transaction(async (tx) => {
    await tx
      .update(accounts)
      .set({ name, role, disabled, sessionVersion: signOut ? a.sessionVersion + 1 : a.sessionVersion })
      .where(eq(accounts.id, a.id));
    await tx.delete(accountTournaments).where(eq(accountTournaments.accountId, a.id));
    if (tids.length) await tx.insert(accountTournaments).values(tids.map((t) => ({ accountId: a.id, tournamentId: t })));
  });
  revalidatePath(ACCOUNTS);
  redirect(withFlash(ACCOUNTS, `Saved ${name}.`));
}

export async function resetAccountPassword(formData: FormData) {
  const me = await requireSiteAdmin();
  const a = await manageable(me, intOr(formData.get("id"), 0), ACCOUNTS);
  const password = rawStr(formData.get("password"));
  const problem = passwordProblem(password);
  if (problem) fail(ACCOUNTS, problem);
  // New password signs them out everywhere.
  await db
    .update(accounts)
    .set({ passwordHash: await hashPassword(password), sessionVersion: a.sessionVersion + 1 })
    .where(eq(accounts.id, a.id));
  if (a.id === me.account.id) await refreshMyCookie(a.id);
  redirect(withFlash(ACCOUNTS, `New password set for ${a.name}.`));
}

export async function deleteAccount(formData: FormData) {
  const me = await requireSiteAdmin();
  const a = await manageable(me, intOr(formData.get("id"), 0), ACCOUNTS);
  if (a.id === me.account.id) fail(ACCOUNTS, "You can’t delete your own account.");
  if (a.role === "owner" && (await ownerCount(a.id)) === 0) fail(ACCOUNTS, "Keep at least one active owner.");
  await db.delete(accounts).where(eq(accounts.id, a.id));
  revalidatePath(ACCOUNTS);
  redirect(withFlash(ACCOUNTS, `Deleted ${a.name}’s account.`));
}

// ---------- your own account ----------

async function refreshMyCookie(id: number) {
  const fresh = await accountById(id);
  if (fresh) (await cookies()).set(SESSION_COOKIE, await signSession(fresh), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_TTL_SECONDS });
}

/** Change your own name or password (scorers too, from the report page). */
export async function updateMyAccount(formData: FormData) {
  const me = await currentOrLogin();
  const back = str(formData.get("back")).startsWith("/") ? str(formData.get("back")) : "/admin/me";
  const name = str(formData.get("name")).slice(0, 60);
  const current = rawStr(formData.get("current"));
  const next = rawStr(formData.get("password"));
  const patch: Partial<typeof accounts.$inferInsert> = {};
  if (name && name !== me.account.name) patch.name = name;
  if (next) {
    if (!(await verifyPassword(current, me.account.passwordHash))) fail(back, "Your current password isn’t right.");
    const problem = passwordProblem(next) ?? (next !== rawStr(formData.get("password2")) ? "The new passwords don’t match." : null);
    if (problem) fail(back, problem);
    patch.passwordHash = await hashPassword(next);
    // Other devices signed in with the old password are signed out; this one stays in.
    patch.sessionVersion = me.account.sessionVersion + 1;
  }
  if (!Object.keys(patch).length) redirect(withFlash(back, "Nothing to change."));
  await db.update(accounts).set(patch).where(eq(accounts.id, me.account.id));
  await refreshMyCookie(me.account.id);
  redirect(withFlash(back, next ? "Password changed. Other devices were signed out." : "Saved."));
}

async function currentOrLogin() {
  const s = await currentAccount();
  if (!s) redirect("/admin/login");
  return s;
}

// ---------- one tournament's people (Settings → People) ----------

const peoplePath = (tid: number) => `/admin/t/${tid}#people`;

/**
 * Add a scorer or a hub-only account for this tournament. Any admin of the tournament can. Hub
 * accounts can only open the hub page and keep the USB hub connected.
 */
export async function addScorer(formData: FormData) {
  const tid = intOr(formData.get("tid"), 0);
  await requireAdmin(tid);
  const role = str(formData.get("role")) === "hub" ? "hub" : "scorer";
  const creds = await newCredentials(formData, peoplePath(tid));
  await db.insert(accounts).values({ ...creds, role, tournamentId: tid });
  revalidatePath(`/admin/t/${tid}`);
  redirect(withFlash(peoplePath(tid), `Added ${role === "hub" ? "hub account" : "scorer"} ${creds.name} (${creds.username}).`));
}

/** A scorer or hub account of this tournament, or redirect. */
async function scorerOf(tid: number, id: number) {
  const a = await accountById(id);
  if (!a || !isMemberRole(a) || a.tournamentId !== tid) fail(peoplePath(tid), "Account not found.");
  return a!;
}

export async function updateScorer(formData: FormData) {
  const tid = intOr(formData.get("tid"), 0);
  await requireAdmin(tid);
  const a = await scorerOf(tid, intOr(formData.get("id"), 0));
  const op = str(formData.get("op"));
  if (op === "delete") {
    await db.delete(accounts).where(eq(accounts.id, a.id));
    revalidatePath(`/admin/t/${tid}`);
    redirect(withFlash(peoplePath(tid), `Removed ${a.name}.`));
  }
  if (op === "toggle") {
    await db.update(accounts).set({ disabled: !a.disabled, sessionVersion: a.sessionVersion + 1 }).where(eq(accounts.id, a.id));
    revalidatePath(`/admin/t/${tid}`);
    redirect(withFlash(peoplePath(tid), a.disabled ? `${a.name} is turned on again.` : `${a.name} is turned off and signed out.`));
  }
  const password = rawStr(formData.get("password"));
  const problem = passwordProblem(password);
  if (problem) fail(peoplePath(tid), problem);
  await db.update(accounts).set({ passwordHash: await hashPassword(password), sessionVersion: a.sessionVersion + 1 }).where(eq(accounts.id, a.id));
  redirect(withFlash(peoplePath(tid), `New password set for ${a.name}.`));
}

/**
 * Add a tournament admin (site admins only): an existing tournament admin by username, or a new
 * account when a password is given.
 */
export async function addTournamentAdmin(formData: FormData) {
  const tid = intOr(formData.get("tid"), 0);
  const me = await requireSiteAdmin();
  const back = peoplePath(tid);
  const username = normalizeUsername(str(formData.get("username")));
  const existing = username ? await db.select().from(accounts).where(eq(accounts.username, username)) : [];
  let id: number;
  if (existing[0]) {
    const a = existing[0];
    if (isSiteAdmin(a)) fail(back, `${a.name} is a site admin and already runs every tournament.`);
    if (isMemberRole(a)) fail(back, `“${username}” is a ${a.role === "hub" ? "hub" : "scorer"} account. Use a different username.`);
    id = a.id;
  } else {
    if (!mayManage(me.account, "event_admin")) fail(back, "You can’t add tournament admins.");
    const creds = await newCredentials(formData, back);
    const [a] = await db.insert(accounts).values({ ...creds, role: "event_admin" }).returning({ id: accounts.id });
    id = a!.id;
  }
  await db.insert(accountTournaments).values({ accountId: id, tournamentId: tid }).onConflictDoNothing();
  revalidatePath(`/admin/t/${tid}`);
  redirect(withFlash(back, existing[0] ? `${existing[0].name} can now run this tournament.` : "Tournament admin added. Give them their username and password."));
}

export async function removeTournamentAdmin(formData: FormData) {
  const tid = intOr(formData.get("tid"), 0);
  await requireSiteAdmin();
  const id = intOr(formData.get("id"), 0);
  await db.delete(accountTournaments).where(and(eq(accountTournaments.accountId, id), eq(accountTournaments.tournamentId, tid)));
  revalidatePath(`/admin/t/${tid}`);
  redirect(withFlash(peoplePath(tid), "Removed from this tournament."));
}

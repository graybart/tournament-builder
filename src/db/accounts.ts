import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "./client";
import { accountTournaments, accounts, tournaments } from "./schema";

export type Account = typeof accounts.$inferSelect;
export type Role = Account["role"];

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  admin: "Site admin",
  event_admin: "Tournament admin",
  scorer: "Scorer",
  hub: "Hub only",
};

/** Owners and site admins run every tournament. */
export const isSiteAdmin = (a: Pick<Account, "role">) => a.role === "owner" || a.role === "admin";
export const isAdminRole = (a: Pick<Account, "role">) => a.role === "owner" || a.role === "admin" || a.role === "event_admin";
/** Accounts that belong to one tournament: scorers and hub-only accounts. */
export const isMemberRole = (a: Pick<Account, "role">) => a.role === "scorer" || a.role === "hub";

export const normalizeUsername = (u: string) => u.trim().toLowerCase();
/** Letters, digits, dot, dash, underscore; 3–40 characters. Returns an error message or null. */
export function usernameProblem(u: string): string | null {
  if (u.length < 3 || u.length > 40) return "Usernames are 3–40 characters.";
  if (!/^[a-z0-9._-]+$/.test(u)) return "Use only letters, numbers, dots, dashes and underscores in usernames.";
  return null;
}

export async function accountCount(): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(accounts);
  return r?.n ?? 0;
}

export async function accountById(id: number): Promise<Account | null> {
  const [a] = await db.select().from(accounts).where(eq(accounts.id, id));
  return a ?? null;
}

export async function accountByUsername(username: string): Promise<Account | null> {
  const [a] = await db.select().from(accounts).where(eq(accounts.username, normalizeUsername(username)));
  return a ?? null;
}

export async function usernameTaken(username: string): Promise<boolean> {
  return !!(await accountByUsername(username));
}

/** Tournament ids an event admin runs. */
export async function tournamentsOf(accountId: number): Promise<number[]> {
  const rows = await db.select({ t: accountTournaments.tournamentId }).from(accountTournaments).where(eq(accountTournaments.accountId, accountId));
  return rows.map((r) => r.t);
}

/** Can this account run tournament `tid` (settings, schedule, scores)? */
export async function canAdmin(a: Account, tid: number): Promise<boolean> {
  if (a.disabled) return false;
  if (isSiteAdmin(a)) return true;
  if (a.role !== "event_admin") return false;
  const [row] = await db
    .select({ t: accountTournaments.tournamentId })
    .from(accountTournaments)
    .where(and(eq(accountTournaments.accountId, a.id), eq(accountTournaments.tournamentId, tid)));
  return !!row;
}

/** Site-wide accounts (owners and site admins) and every event admin, for Settings → Accounts. */
export async function listAdminAccounts() {
  const list = await db
    .select()
    .from(accounts)
    .where(inArray(accounts.role, ["owner", "admin", "event_admin"]))
    .orderBy(asc(accounts.role), asc(accounts.username));
  const links = list.length
    ? await db
        .select({ a: accountTournaments.accountId, t: accountTournaments.tournamentId, name: tournaments.name })
        .from(accountTournaments)
        .innerJoin(tournaments, eq(tournaments.id, accountTournaments.tournamentId))
    : [];
  return list.map((a) => ({ ...a, tournaments: links.filter((l) => l.a === a.id).map((l) => ({ id: l.t, name: l.name })) }));
}

/** People for one tournament's People section: its event admins and its scorers. */
export async function listTournamentPeople(tid: number) {
  const admins = await db
    .select({ id: accounts.id, username: accounts.username, name: accounts.name, disabled: accounts.disabled, lastLoginAt: accounts.lastLoginAt })
    .from(accountTournaments)
    .innerJoin(accounts, eq(accounts.id, accountTournaments.accountId))
    .where(eq(accountTournaments.tournamentId, tid))
    .orderBy(asc(accounts.username));
  const members = await db
    .select({ id: accounts.id, username: accounts.username, name: accounts.name, disabled: accounts.disabled, lastLoginAt: accounts.lastLoginAt, role: accounts.role })
    .from(accounts)
    .where(and(inArray(accounts.role, ["scorer", "hub"]), eq(accounts.tournamentId, tid)))
    .orderBy(asc(accounts.username));
  return { admins, scorers: members.filter((m) => m.role === "scorer"), hubs: members.filter((m) => m.role === "hub") };
}

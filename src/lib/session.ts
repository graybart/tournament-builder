import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySession, type Session } from "./auth";
import { accountById, canAdmin, isAdminRole, isSiteAdmin, type Account } from "@/db/accounts";

export interface AdminSession extends Session {
  account: Account;
}

/** The signed-in account, if its cookie is valid and the account is still active and unchanged. */
export async function currentAccount(): Promise<AdminSession | null> {
  const jar = await cookies();
  const s = await verifySession(jar.get(SESSION_COOKIE)?.value);
  if (!s) return null;
  const a = await accountById(s.uid);
  if (!a || a.disabled || a.sessionVersion !== s.v) return null;
  // The edit log uses the account's current name.
  return { ...s, name: a.name, account: a };
}

/**
 * Use in admin server components and every server action. Redirects to sign-in when signed out,
 * and away when this account may not run `tid` (or isn't an admin at all).
 */
export async function requireAdmin(tid?: number): Promise<AdminSession> {
  const s = await currentAccount();
  if (!s) redirect("/admin/login");
  if (!isAdminRole(s.account)) redirect("/report");
  if (tid !== undefined && !(await canAdmin(s.account, tid))) redirect("/admin?error=" + encodeURIComponent("You don’t have access to that tournament."));
  return s;
}

/** Owners and site admins: create tournaments, manage tournament admins. */
export async function requireSiteAdmin(): Promise<AdminSession> {
  const s = await requireAdmin();
  if (!isSiteAdmin(s.account)) redirect("/admin?error=" + encodeURIComponent("Only site admins can do that."));
  return s;
}

/** Owners: manage site admins and other owners. */
export async function requireOwner(): Promise<AdminSession> {
  const s = await requireAdmin();
  if (s.account.role !== "owner") redirect("/admin?error=" + encodeURIComponent("Only an owner can do that."));
  return s;
}

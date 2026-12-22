import "server-only";
import { canAdmin, isAdminRole } from "@/db/accounts";
import { currentAccount, type AdminSession } from "./session";

/** The signed-in admin for an API route when they may run `tid`, or null (the route answers 401). */
export async function apiAdmin(tid: number): Promise<AdminSession | null> {
  const s = await currentAccount();
  if (!s || !isAdminRole(s.account) || !(await canAdmin(s.account, tid))) return null;
  return s;
}

export const unauthorized = () => Response.json({ error: "Sign in as an admin for this tournament." }, { status: 401 });

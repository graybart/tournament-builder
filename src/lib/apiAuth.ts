import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { tournaments } from "@/db/schema";
import { canAdmin, isAdminRole } from "@/db/accounts";
import { currentAccount, type AdminSession } from "./session";

/** The signed-in admin for an API route when they may run `tid`, or null (the route answers 401). */
export async function apiAdmin(tid: number): Promise<AdminSession | null> {
  const s = await currentAccount();
  if (!s || !isAdminRole(s.account) || !(await canAdmin(s.account, tid))) return null;
  return s;
}

/**
 * Who may feed the USB hub's messages in and read the hub view: the tournament's admins, and its
 * scorers when live scoreboards and "Scorers can run the hub" are on.
 */
export async function apiHubRunner(tid: number): Promise<AdminSession | null> {
  const s = await currentAccount();
  if (!s) return null;
  if (isAdminRole(s.account)) return (await canAdmin(s.account, tid)) ? s : null;
  if (s.account.role !== "scorer" || s.account.tournamentId !== tid) return null;
  const [t] = await db.select({ settings: tournaments.settings }).from(tournaments).where(eq(tournaments.id, tid));
  return t?.settings.liveScoreboards && t.settings.hubScorers ? s : null;
}

export const unauthorized = () => Response.json({ error: "Sign in as an admin for this tournament." }, { status: 401 });

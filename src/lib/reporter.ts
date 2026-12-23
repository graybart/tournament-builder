import "server-only";
import { cookies } from "next/headers";
import { REPORT_COOKIE, verifyReporter } from "./auth";
import { currentAccount } from "./session";
import { canAdmin, isAdminRole } from "@/db/accounts";
import type { ReportingSettings } from "@/engine/types";
import { reportingOf } from "./reporting";

/** Who is reporting scores for a tournament, and how they got in. */
export type Reporter =
  | { via: "admin"; name: string; accountId: number }
  | { via: "scorer"; name: string; accountId: number }
  | { via: "password"; name: string; accountId: null };

/**
 * The signed-in reporter for this tournament, or null. Admins of the tournament always count;
 * scorers only in "scorer accounts" mode, password reporters only in "scoring password" mode.
 */
export async function currentReporter(t: { id: number; settings: { reporting?: ReportingSettings }; reportPasswordVersion: number }): Promise<Reporter | null> {
  const r = reportingOf(t.settings.reporting);
  const s = await currentAccount();
  if (s) {
    if (isAdminRole(s.account) && (await canAdmin(s.account, t.id))) return { via: "admin", name: s.account.name, accountId: s.account.id };
    if (s.account.role === "scorer" && s.account.tournamentId === t.id && r.mode === "scorers") return { via: "scorer", name: s.account.name, accountId: s.account.id };
  }
  if (r.mode === "password") {
    const p = await verifyReporter((await cookies()).get(REPORT_COOKIE)?.value);
    if (p && p.tid === t.id && p.v === t.reportPasswordVersion) return { via: "password", name: p.name, accountId: null };
  }
  return null;
}

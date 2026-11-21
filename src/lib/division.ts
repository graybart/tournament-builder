import "server-only";
import { cookies } from "next/headers";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { divisions, tournaments } from "@/db/schema";

export const divisionCookie = (tid: number) => `tb_div_${tid}`;

export type DivisionRow = typeof divisions.$inferSelect;

/** Display code for chips: the division's code, else its name. */
export function divisionCode(d: Pick<DivisionRow, "code" | "name">) {
  return d.code.trim() || d.name;
}

/**
 * The organizer's current division for a tournament (remembered per browser in a cookie).
 * Falls back to the first division. `multi` is the tournament's multi-division setting.
 */
export async function getDivisionContext(tid: number) {
  const [t] = await db.select({ settings: tournaments.settings }).from(tournaments).where(eq(tournaments.id, tid));
  const list = await db
    .select()
    .from(divisions)
    .where(eq(divisions.tournamentId, tid))
    .orderBy(asc(divisions.sortOrder), asc(divisions.id));
  const wanted = Number((await cookies()).get(divisionCookie(tid))?.value);
  const current = list.find((d) => d.id === wanted) ?? list[0] ?? null;
  return { divisions: list, current, multi: !!t?.settings.multiDivision };
}

/** Division from a form's `div` field if it belongs to the tournament, else the current one. */
export async function divisionFromForm(formData: FormData, tid: number) {
  const ctx = await getDivisionContext(tid);
  const asked = Number(formData.get("div"));
  return ctx.divisions.find((d) => d.id === asked) ?? ctx.current;
}

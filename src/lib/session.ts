import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySession, type Session } from "./auth";

/** Use in admin server components and every server action. Redirects to login if signed out. */
export async function requireAdmin(): Promise<Session> {
  const jar = await cookies();
  const session = await verifySession(jar.get(SESSION_COOKIE)?.value);
  if (!session) redirect("/admin/login");
  return session;
}

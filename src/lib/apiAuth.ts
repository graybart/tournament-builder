import "server-only";
import { cookies } from "next/headers";
import { SESSION_COOKIE, verifySession, type Session } from "./auth";

/** The signed-in director for an API route, or null (the route answers 401). */
export async function apiAdmin(): Promise<Session | null> {
  const jar = await cookies();
  return verifySession(jar.get(SESSION_COOKIE)?.value);
}

export const unauthorized = () => Response.json({ error: "Sign in as the tournament director." }, { status: 401 });

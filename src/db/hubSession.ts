// Which page has the USB scoreboard hub for a tournament. The holding page sends its messages (and a
// heartbeat every few seconds) with a random client id; other pages see who holds it, and admins can
// disconnect it. Takes a transaction (tests use it).
import { eq } from "drizzle-orm";
import type { Tx } from "./client";
import { hubSessions, type HubSessionInfo } from "./schema";

/** A holder not heard from for this long has let go (closed the tab, lost the network). */
export const HUB_SESSION_STALE_MS = 20_000;

export interface HubHolder {
  accountId: number | null;
  name: string;
  username: string;
}

export type ClaimResult = { ok: true } | { ok: false; reason: "kicked"; by: string } | { ok: false; reason: "held"; holder: HubSessionView };

export interface HubSessionView {
  name: string;
  username: string;
  startedAt: string | null;
  lastSeenAt: string | null;
  info: HubSessionInfo | null;
  /** This is the asking page's own session. */
  mine: boolean;
}

const fresh = (d: Date | null, now: Date) => !!d && now.getTime() - d.getTime() < HUB_SESSION_STALE_MS;

function view(row: typeof hubSessions.$inferSelect, clientId: string | null): HubSessionView {
  return {
    name: row.name,
    username: row.username,
    startedAt: row.startedAt?.toISOString() ?? null,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    info: row.info ?? null,
    mine: !!clientId && row.clientId === clientId,
  };
}

/**
 * A page with the hub connected checks in: takes the hub if nobody (fresh) has it, or keeps it.
 * Refused when another page has it, or when an admin disconnected this page.
 */
export async function claimHub(tx: Tx, tournamentId: number, clientId: string, who: HubHolder, info: HubSessionInfo | null, now = new Date()): Promise<ClaimResult> {
  const [row] = await tx.select().from(hubSessions).where(eq(hubSessions.tournamentId, tournamentId)).for("update");
  if (row?.kickedClientId === clientId) return { ok: false, reason: "kicked", by: row.kickedBy ?? "An admin" };
  if (row?.clientId && row.clientId !== clientId && fresh(row.lastSeenAt, now)) return { ok: false, reason: "held", holder: view(row, clientId) };
  const same = row?.clientId === clientId;
  const values = {
    clientId,
    accountId: who.accountId,
    name: who.name,
    username: who.username,
    startedAt: same ? row!.startedAt : now,
    lastSeenAt: now,
    info: info ?? (same ? row!.info : null),
  };
  await tx
    .insert(hubSessions)
    .values({ tournamentId, ...values })
    .onConflictDoUpdate({ target: hubSessions.tournamentId, set: values });
  return { ok: true };
}

/** The page disconnected the hub on purpose (or closed): others may take it right away. */
export async function releaseHub(tx: Tx, tournamentId: number, clientId: string) {
  const [row] = await tx.select().from(hubSessions).where(eq(hubSessions.tournamentId, tournamentId));
  if (row?.clientId === clientId) await tx.update(hubSessions).set({ clientId: null, lastSeenAt: null }).where(eq(hubSessions.tournamentId, tournamentId));
}

/** An admin disconnects whoever has the hub; that page stops on its next check-in. */
export async function kickHub(tx: Tx, tournamentId: number, by: string): Promise<string | null> {
  const [row] = await tx.select().from(hubSessions).where(eq(hubSessions.tournamentId, tournamentId));
  if (!row?.clientId) return null;
  await tx.update(hubSessions).set({ kickedClientId: row.clientId, kickedBy: by, clientId: null, lastSeenAt: null }).where(eq(hubSessions.tournamentId, tournamentId));
  return row.name;
}

/** Who has the hub right now (null when nobody has checked in recently). */
export async function hubSession(tx: Tx, tournamentId: number, clientId: string | null, now = new Date()): Promise<HubSessionView | null> {
  const [row] = await tx.select().from(hubSessions).where(eq(hubSessions.tournamentId, tournamentId));
  if (!row?.clientId || !fresh(row.lastSeenAt, now)) return null;
  return view(row, clientId);
}

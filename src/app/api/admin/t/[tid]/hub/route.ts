import { eq } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { teams, tournaments } from "@/db/schema";
import { hubView, ingestHub, listAlerts } from "@/db/hub";
import { bump } from "@/db/mutate";
import { apiHubRunner, unauthorized } from "@/lib/apiAuth";
import { validateMsg, type PostedMsg } from "@/lib/hub/protocol";

export const dynamic = "force-dynamic";

/**
 * The Hub page posts the court messages it read from the USB hub here (signed-in director only):
 *   POST {"messages": [{"t":"score",...}, {"t":"hb",...}, {"t":"reboot","court":3,"rid":"..."}]}
 * Score messages are sent as they arrive; heartbeats at most every few seconds per court.
 * Re-sending the same messages is harmless.
 */
export async function POST(req: Request, { params }: { params: Promise<{ tid: string }> }) {
  const tid = Number((await params).tid);
  if (!(await apiHubRunner(tid))) return unauthorized();
  let body: { messages?: unknown };
  try {
    body = (await req.json()) as { messages?: unknown };
  } catch {
    return Response.json({ error: "Body must be JSON." }, { status: 400 });
  }
  if (!Array.isArray(body.messages) || body.messages.length > 500) return Response.json({ error: "Send up to 500 messages in `messages`." }, { status: 400 });
  const msgs: PostedMsg[] = [];
  for (const raw of body.messages) {
    const m = validateMsg(raw);
    if (typeof m === "string") continue;
    if (m.t === "score" || m.t === "hb") msgs.push(m);
    else if (m.t === "reboot") {
      const rid = String((raw as { rid?: unknown }).rid ?? "").slice(0, 64);
      if (rid) msgs.push({ ...m, rid });
    }
  }
  const [t] = await db.select({ id: tournaments.id, settings: tournaments.settings }).from(tournaments).where(eq(tournaments.id, tid));
  if (!t) return Response.json({ error: "Tournament not found." }, { status: 404 });
  if (!t.settings.liveScoreboards) return Response.json({ error: "Live scoreboards are off for this tournament (Settings → Advanced features)." }, { status: 409 });
  const result = await db.transaction(async (tx) => {
    const r = await ingestHub(tx as unknown as Tx, tid, msgs);
    // A match that just went Live changes the public schedule; plain point changes don't need a refetch.
    if (r.statusChanged) await bump(tx as unknown as Tx, tid);
    return r;
  });
  return Response.json(result);
}

/** Everything the Hub page shows from the server: courts, attached matches, derived sets, alerts. */
export async function GET(_req: Request, { params }: { params: Promise<{ tid: string }> }) {
  const tid = Number((await params).tid);
  if (!(await apiHubRunner(tid))) return unauthorized();
  const out = await db.transaction(async (tx) => {
    const courts = await hubView(tx as unknown as Tx, tid);
    const alerts = await listAlerts(tx as unknown as Tx, tid);
    const names = await tx.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.tournamentId, tid));
    return { courts, alerts, teams: Object.fromEntries(names.map((n) => [n.id, n.name])) };
  });
  return Response.json(out, { headers: { "Cache-Control": "no-store" } });
}

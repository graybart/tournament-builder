import { eq } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { teams, tournaments } from "@/db/schema";
import { hubView, ingestHub, listAlerts } from "@/db/hub";
import { bump } from "@/db/mutate";
import { claimHub, hubSession, releaseHub } from "@/db/hubSession";
import type { HubSessionInfo } from "@/db/schema";
import { apiHubRunner, unauthorized } from "@/lib/apiAuth";
import { validateMsg, type PostedMsg } from "@/lib/hub/protocol";

export const dynamic = "force-dynamic";

const CLIENT_ID = /^[A-Za-z0-9-]{8,64}$/;

function cleanInfo(raw: unknown): HubSessionInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return {
    fw: typeof r.fw === "string" ? r.fw.slice(0, 40) : undefined,
    chan: num(r.chan),
    up: num(r.up),
    rx: num(r.rx),
    postedAt: typeof r.postedAt === "string" ? r.postedAt.slice(0, 40) : null,
    queued: num(r.queued),
  };
}

/**
 * The Hub page posts the court messages it read from the USB hub here (signed-in admins, and
 * scorers when allowed):
 *   POST {"clientId": "...", "messages": [{"t":"score",...}, {"t":"hb",...}, {"t":"reboot","court":3,"rid":"..."}], "info": {...}}
 * Score messages are sent as they arrive; heartbeats at most every few seconds per court. The page
 * also checks in every few seconds while connected (messages may be empty), which keeps it the
 * hub's holder; another page's messages are refused with 409 while it holds the hub.
 *   POST {"clientId": "...", "release": true}   — this page disconnected the hub.
 * Re-sending the same messages is harmless.
 */
export async function POST(req: Request, { params }: { params: Promise<{ tid: string }> }) {
  const tid = Number((await params).tid);
  const who = await apiHubRunner(tid);
  if (!who) return unauthorized();
  let body: { messages?: unknown; clientId?: unknown; release?: unknown; info?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "Body must be JSON." }, { status: 400 });
  }
  const clientId = typeof body.clientId === "string" && CLIENT_ID.test(body.clientId) ? body.clientId : null;
  if (clientId && body.release === true) {
    await db.transaction((tx) => releaseHub(tx as unknown as Tx, tid, clientId));
    return Response.json({ ok: true });
  }
  if (!Array.isArray(body.messages) || body.messages.length > 500) return Response.json({ error: "Send up to 500 messages in `messages`." }, { status: 400 });
  if (clientId) {
    const claim = await db.transaction((tx) =>
      claimHub(tx as unknown as Tx, tid, clientId, { accountId: who.account.id, name: who.account.name, username: who.account.username }, cleanInfo(body.info)),
    );
    if (!claim.ok)
      return Response.json(
        claim.reason === "kicked"
          ? { error: `${claim.by} disconnected this computer from the hub.`, reason: "kicked", by: claim.by }
          : { error: `The hub is connected on another computer, signed in as ${claim.holder.name}.`, reason: "held", holder: claim.holder },
        { status: 409 },
      );
  }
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
  // A check-in with nothing new from the courts.
  if (!msgs.length) return Response.json({ ok: true, statusChanged: false });
  const result = await db.transaction(async (tx) => {
    const r = await ingestHub(tx as unknown as Tx, tid, msgs);
    // A match that just went Live changes the public schedule; plain point changes don't need a refetch.
    if (r.statusChanged) await bump(tx as unknown as Tx, tid);
    return r;
  });
  return Response.json(result);
}

/** Everything the Hub page shows from the server: courts, attached matches, derived sets, alerts. */
export async function GET(req: Request, { params }: { params: Promise<{ tid: string }> }) {
  const tid = Number((await params).tid);
  if (!(await apiHubRunner(tid))) return unauthorized();
  const asked = new URL(req.url).searchParams.get("client");
  const clientId = asked && CLIENT_ID.test(asked) ? asked : null;
  const out = await db.transaction(async (tx) => {
    const courts = await hubView(tx as unknown as Tx, tid);
    const alerts = await listAlerts(tx as unknown as Tx, tid);
    const names = await tx.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.tournamentId, tid));
    const session = await hubSession(tx as unknown as Tx, tid, clientId);
    return { courts, alerts, teams: Object.fromEntries(names.map((n) => [n.id, n.name])), session };
  });
  return Response.json(out, { headers: { "Cache-Control": "no-store" } });
}

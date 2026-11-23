import { parseBoardPayload } from "@/lib/board";
import { saveBoardByKey } from "@/db/boards";

export const dynamic = "force-dynamic";

/**
 * Scoreboard devices (e.g. an ESP32 on each court) POST the board's state here:
 *
 *   POST /api/scoreboard
 *   Authorization: Bearer <court device key>      (or ?key=<key>)
 *   Content-Type: application/json
 *   {"left": 18, "right": 15, "set": 2, "sets": [{"left": 25, "right": 21}]}
 *
 * Only left/right are required. Send on every change (and every ~30 s as a heartbeat).
 * Responds 204 on success, 401 for an unknown key, 400 for a bad payload.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const auth = req.headers.get("authorization") ?? "";
  const key = (auth.toLowerCase().startsWith("bearer ") ? auth.slice(7) : url.searchParams.get("key") ?? "").trim();
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Body must be JSON." }, { status: 400 });
  }
  const parsed = parseBoardPayload(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const saved = await saveBoardByKey(key, parsed.state);
  if (!saved) return Response.json({ error: "Unknown device key." }, { status: 401 });
  return new Response(null, { status: 204 });
}

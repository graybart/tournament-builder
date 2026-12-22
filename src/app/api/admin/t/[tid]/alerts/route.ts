import { db, type Tx } from "@/db/client";
import { listAlerts } from "@/db/hub";
import { apiAdmin, unauthorized } from "@/lib/apiAuth";

export const dynamic = "force-dynamic";

/** Open scoreboard alerts for the admin notification bell. */
export async function GET(_req: Request, { params }: { params: Promise<{ tid: string }> }) {
  const tid = Number((await params).tid);
  if (!(await apiAdmin(tid))) return unauthorized();
  const alerts = await db.transaction((tx) => listAlerts(tx as unknown as Tx, tid));
  return Response.json({ alerts }, { headers: { "Cache-Control": "no-store" } });
}

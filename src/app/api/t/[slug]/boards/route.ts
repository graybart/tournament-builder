import { getBoardsBySlug } from "@/db/boards";

export const dynamic = "force-dynamic";

/**
 * Live scoreboard states for every court, polled every ~2 s by pages that show them.
 * Cached at the CDN for 1 s so viewers share one database read per second.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const boards = await getBoardsBySlug((await params).slug);
  if (!boards) return new Response("Not found", { status: 404 });
  return Response.json(
    { at: new Date().toISOString(), boards },
    { headers: { "Cache-Control": "public, max-age=0, s-maxage=1, stale-while-revalidate=2" } },
  );
}

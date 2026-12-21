import { getRevision } from "@/db/public";
import { getBoards } from "@/db/boards";

export const dynamic = "force-dynamic";

/**
 * Tiny "has anything changed?" endpoint, polled by every open public page.
 * Cached at the CDN for 5 seconds, so the database sees at most a few requests per 5s no matter
 * how many people are watching. Clients add a 5-second bucket to the URL (?b=…) so everyone in
 * the same window shares one cache entry.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = await getRevision(slug);
  if (!r) return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, s-maxage=30" } });
  // While a court scoreboard is live, the live scores ride along (one poll per phone, not two),
  // and the cache is shorter so scores stay within a few seconds.
  const live = r.boards ? await getBoards(r.id) : undefined;
  return new Response(JSON.stringify({ rev: r.rev, updatedAt: r.updatedAt.toISOString(), boards: !!r.boards, live }), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": r.boards ? "public, max-age=0, s-maxage=2, stale-while-revalidate=4" : "public, max-age=0, s-maxage=5, stale-while-revalidate=10",
      ...(r.boards ? {} : { ETag: `"r${r.rev}"` }),
    },
  });
}

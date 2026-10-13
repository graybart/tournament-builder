import { getPublicSnapshot } from "@/db/public";

export const dynamic = "force-dynamic";

/**
 * Full public data for one revision. `?rev=N` makes the URL unique per revision, so a matching
 * response never changes and can be cached forever by the CDN and the browser. If the data has
 * moved on (or rev is missing), the current data is returned with a short cache instead.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const wanted = Number(new URL(req.url).searchParams.get("rev"));
  const snap = await getPublicSnapshot(slug);
  if (!snap) return new Response("Not found", { status: 404 });
  const exact = Number.isInteger(wanted) && wanted === snap.rev;
  return new Response(JSON.stringify(snap), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": exact ? "public, max-age=31536000, immutable" : "public, max-age=0, s-maxage=5",
    },
  });
}

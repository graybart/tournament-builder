import { getPublicSnapshot } from "@/db/public";
import { letterTileSvg, svgResponse } from "@/lib/tournamentIcon";

/** A tournament without a logo: its first letter on a gold tile, like the public header. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const snap = await getPublicSnapshot((await params).slug);
  return svgResponse(letterTileSvg(snap?.tournament.name));
}

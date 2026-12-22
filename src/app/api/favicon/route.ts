import { getLiveTournaments } from "@/db/queries";
import { NEUTRAL_ICON_SVG, letterTileSvg, svgResponse } from "@/lib/tournamentIcon";

export const dynamic = "force-dynamic";

/**
 * The site's /favicon.ico (rewritten here). Browsers ask for it when a page's own icon hasn't
 * loaded yet and may remember it for the whole site, so it's the live tournament's icon, never
 * the app's GT icon.
 */
export async function GET() {
  const live = await getLiveTournaments();
  const only = live.length === 1 ? live[0]! : null;
  if (only?.logoUrl) return Response.redirect(only.logoUrl, 302);
  return svgResponse(only ? letterTileSvg(only.name) : NEUTRAL_ICON_SVG);
}

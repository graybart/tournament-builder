import { getPublicSnapshot } from "@/db/public";

/** A tournament without a logo: its first letter on a gold tile, like the public header. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const snap = await getPublicSnapshot((await params).slug);
  const letter = (snap?.tournament.name.trim().charAt(0) || "T").toUpperCase().replace(/[<>&"']/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#B39051"/><text x="32" y="45" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="38" font-weight="900" fill="#051E39">${letter}</text></svg>`;
  return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=3600" } });
}

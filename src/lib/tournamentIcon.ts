// Tab icons for public pages: a tournament's logo, or its first letter on a gold tile (like the
// public header). The app's own GT icon is only for admin and reporting pages.

export function letterTileSvg(name: string | null | undefined): string {
  const letter = ((name ?? "").trim().charAt(0) || "T").toUpperCase().replace(/[<>&"']/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#B39051"/><text x="32" y="45" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="38" font-weight="900" fill="#051E39">${letter}</text></svg>`;
}

/** A neutral icon when no one tournament is on the public site: a navy volleyball on gold. */
export const NEUTRAL_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#B39051"/><g fill="none" stroke="#051E39" stroke-width="4" stroke-linecap="round"><circle cx="32" cy="32" r="18"/><path d="M32 14c-6 8-6 22 0 36M14.5 27c9-3 22 1 33 12M20 46c4-10 15-19 29-19"/></g></svg>`;

/** Changes when the icon would change, so browsers fetch the new one instead of a cached icon. */
export function iconVersion(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) | 0;
  return (h >>> 0).toString(36);
}

export const svgResponse = (svg: string) => new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=300" } });
